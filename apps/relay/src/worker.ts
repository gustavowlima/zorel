// The relay on Cloudflare (specs/021-mobile-app/relay.md). A Worker sends each server to one Durable Object, named by
// the server's id: the room. The room holds the server's outbound WebSocket and carries the phones' requests and sockets
// to it as opaque frames (protocol.ts). It keeps no payload and no secret; the phone and the server seal everything end
// to end. Limits per address are not here: a Worker's memory is per instance, so those belong to a Cloudflare rate
// limiting rule.
import { DurableObject } from "cloudflare:workers"
import { b64u, verifyServer } from "./auth.ts"
import { type Bytes, decodeFrame, encodeFrame, Kind, keyOf, newId } from "./protocol.ts"

export const LIMITS = {
  requestTimeoutMs: 60_000, // a server that doesn't answer a request in this long gives 504
  maxBody: 24 * 1024 * 1024, // bytes of one request (attachments are up to 20 MB, plus the seal)
  maxMessage: 8 * 1024 * 1024, // bytes of one phone socket message
  maxPending: 64 // requests waiting on one server; more gives 503 "busy"
}
const AUTH_MS = 10_000 // a server connection that hasn't signed in by then is closed
const SERVER_ID = /^[A-Za-z0-9_-]{43}$/ // a SHA-256 fingerprint, base64url, as devices.ts writes it

// What the socket remembers across hibernation: a server's sign-in state, or a phone's channel.
type Attachment = { readonly role: "server"; readonly expect: string; readonly nonce: string; readonly id?: string } | { readonly role: "phone"; readonly channel: string }

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  // Optional overrides of LIMITS (tests use them to stay fast; production leaves them unset).
  REQUEST_TIMEOUT_MS?: string
  REQUEST_MAX_BODY?: string
  PHONE_MAX_MESSAGE?: string
}
const num = (value: string | undefined, fallback: number) => (value === undefined ? fallback : Number(value))

const text = (message: string, status: number) => new Response(message, { status, headers: { "cache-control": "no-store" } })
const bytesResponse = (body: Bytes) => new Response(body, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } })
const bytesOfKey = (hex: string): Bytes => {
  const out: Bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return out
}
// The one place a socket's attachment is read back: it is written by serializeAttachment with an Attachment.
const attachOf = (ws: WebSocket): Attachment | undefined => (ws.deserializeAttachment() ?? undefined) as Attachment | undefined

function parseAuth(raw: string): { jwk: JsonWebKey; sig: string } | undefined {
  try {
    const m = JSON.parse(raw)
    return m.t === "auth" && typeof m.sig === "string" && typeof m.jwk === "object" && m.jwk !== null ? { jwk: m.jwk, sig: m.sig } : undefined
  } catch {
    return undefined
  }
}

export class Room extends DurableObject<Env> {
  // Requests waiting on the server's answer, by request id. Lives while the room is awake; a request in flight keeps it awake.
  private readonly pending = new Map<string, (status: number, body?: Bytes) => void>()
  private limits() {
    const env = this.env
    return {
      requestTimeoutMs: num(env.REQUEST_TIMEOUT_MS, LIMITS.requestTimeoutMs),
      maxBody: num(env.REQUEST_MAX_BODY, LIMITS.maxBody),
      maxMessage: num(env.PHONE_MAX_MESSAGE, LIMITS.maxMessage),
      maxPending: LIMITS.maxPending
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const route = request.headers.get("x-route")
    if (route === "register") return this.register(request.headers.get("x-server-id") ?? "")
    if (route === "msg") return this.forward(request)
    if (route === "ws") return this.openPhone()
    return text("not found", 404)
  }

  // A server's outbound socket: it gets a nonce, and must sign it with its identity key before anything else.
  private register(expect: string): Response {
    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    const nonce = b64u(crypto.getRandomValues(new Uint8Array(32)))
    this.ctx.acceptWebSocket(server, ["server"])
    server.serializeAttachment({ role: "server", expect, nonce } satisfies Attachment)
    server.send(JSON.stringify({ t: "hello", nonce }))
    void this.ctx.storage.setAlarm(Date.now() + AUTH_MS)
    return new Response(null, { status: 101, webSocket: client })
  }

  // One phone request: its body goes to the server as a REQUEST frame; the answer comes back as the response.
  private async forward(request: Request): Promise<Response> {
    const server = this.signedServer()
    if (!server) return text("server not connected", 503)
    if (Number(request.headers.get("content-length") ?? 0) > this.limits().maxBody) return text("too large", 413)
    const body = new Uint8Array(await request.arrayBuffer())
    if (body.byteLength > this.limits().maxBody) return text("too large", 413)
    if (this.pending.size >= this.limits().maxPending) return text("busy", 503)
    const id = newId()
    const key = keyOf(id)
    const answer = new Promise<Response>((resolve) => {
      const timer = setTimeout(() => finish(504), this.limits().requestTimeoutMs)
      const finish = (status: number, bytes?: Bytes) => {
        clearTimeout(timer)
        this.pending.delete(key)
        resolve(status === 200 && bytes ? bytesResponse(bytes) : text(status === 504 ? "no answer in time" : "server offline", status))
      }
      this.pending.set(key, finish)
    })
    server.send(encodeFrame(id, Kind.REQUEST, body))
    return answer
  }

  // A phone's socket: the server learns a channel opened, and every message the phone sends goes to it on that channel.
  private openPhone(): Response {
    const server = this.signedServer()
    if (!server) return text("server not connected", 503)
    const pair = new WebSocketPair()
    const client = pair[0]
    const phone = pair[1]
    const channel = newId()
    this.ctx.acceptWebSocket(phone, ["phone"])
    phone.serializeAttachment({ role: "phone", channel: keyOf(channel) } satisfies Attachment)
    server.send(encodeFrame(channel, Kind.OPEN))
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const a = attachOf(ws)
    if (!a) return ws.close(1011, "no state")
    if (a.role === "server") return this.fromServer(ws, a, message)
    return this.fromPhone(ws, a, message)
  }

  private async fromServer(ws: WebSocket, a: Extract<Attachment, { role: "server" }>, message: string | ArrayBuffer): Promise<void> {
    if (a.id === undefined) {
      // Not signed in yet: the first message must be the signed nonce, from the key whose fingerprint is this room's name.
      const auth = typeof message === "string" ? parseAuth(message) : undefined
      const id = auth ? await verifyServer(a.nonce, auth.jwk, auth.sig) : undefined
      if (!id || id !== a.expect) return ws.close(4401, "not the server's key")
      for (const other of this.ctx.getWebSockets("server")) if (other !== ws) other.close(4000, "replaced by a newer connection")
      ws.serializeAttachment({ role: "server", expect: a.expect, nonce: a.nonce, id } satisfies Attachment)
      console.log(`server ${id.slice(0, 8)} connected`)
      return ws.send(JSON.stringify({ t: "ok", id }))
    }
    if (typeof message === "string") return
    const frame = decodeFrame(new Uint8Array(message))
    if (!frame) return
    if (frame.kind === Kind.RESPONSE) this.pending.get(frame.key)?.(200, frame.payload.slice())
    else if (frame.kind === Kind.DOWN) this.phoneOn(frame.key)?.send(frame.payload.slice())
    else if (frame.kind === Kind.CLOSE) this.phoneOn(frame.key)?.close(1000, "closed by the server")
  }

  private fromPhone(ws: WebSocket, a: Extract<Attachment, { role: "phone" }>, message: string | ArrayBuffer): void {
    if (typeof message === "string") {
      ws.close(1003, "binary only")
      return
    }
    if (message.byteLength > this.limits().maxMessage) {
      ws.close(1009, "message too big")
      return
    }
    const server = this.signedServer()
    if (!server) {
      ws.close(1013, "server not connected")
      return
    }
    server.send(encodeFrame(bytesOfKey(a.channel), Kind.UP, new Uint8Array(message)))
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    const a = attachOf(ws)
    if (a?.role === "phone") {
      this.signedServer()?.send(encodeFrame(bytesOfKey(a.channel), Kind.CLOSE))
    } else if (a?.role === "server" && a.id !== undefined && !this.signedServers().some((s) => s !== ws)) {
      // The server's last connection went: its requests fail, and its phones are told why.
      for (const finish of this.pending.values()) finish(503)
      this.pending.clear()
      for (const phone of this.ctx.getWebSockets("phone")) phone.close(1012, "server went away")
      console.log(`server ${a.id.slice(0, 8)} left`)
    }
    try {
      ws.close(code, reason)
    } catch {
      // already closed
    }
  }

  override async alarm(): Promise<void> {
    for (const ws of this.ctx.getWebSockets("server")) {
      const a = attachOf(ws)
      if (a?.role === "server" && a.id === undefined) ws.close(4408, "not signed in in time")
    }
  }

  private signedServers(): WebSocket[] {
    return this.ctx.getWebSockets("server").filter((ws) => {
      const a = attachOf(ws)
      return a?.role === "server" && a.id !== undefined
    })
  }
  private signedServer(): WebSocket | undefined {
    return this.signedServers()[0]
  }
  private phoneOn(channelKey: string): WebSocket | undefined {
    return this.ctx.getWebSockets("phone").find((ws) => {
      const a = attachOf(ws)
      return a?.role === "phone" && a.channel === channelKey
    })
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const register = /^\/register\/([A-Za-z0-9_-]{43})$/.exec(url.pathname)
    const phone = /^\/s\/([A-Za-z0-9_-]{43})\/(msg|ws)$/.exec(url.pathname)
    if (!register && !phone) return text("not found", 404)
    const serverId = (register?.[1] ?? phone?.[1]) as string
    if (!SERVER_ID.test(serverId)) return text("not found", 404)
    const route = register ? "register" : phone?.[2] === "ws" ? "ws" : "msg"
    if ((route === "register" || route === "ws") && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return text("upgrade required", 426)
    const headers = new Headers(request.headers)
    headers.set("x-route", route)
    headers.set("x-server-id", serverId)
    return env.ROOM.get(env.ROOM.idFromName(serverId)).fetch(new Request(request, { headers }))
  }
} satisfies ExportedHandler<Env>

// The relay on Cloudflare (specs/021-mobile-app/relay.md), in Effect (specs/051-zorel-cloud, section 1: everything is Effect, the
// room included). The sockets' runtime calls (acceptWebSocket, getWebSockets, attachments) stay direct and synchronous, so
// hibernation works as before; Effect runs the logic around them, one `runPromise` per event. A Worker sends each server to one Durable Object, named by
// the server's id: the room. The room holds the server's outbound WebSocket and carries the phones' requests and sockets
// to it as opaque frames (protocol.ts). It keeps no payload and no secret; the phone and the server seal everything end
// to end. Limits per address are not here: a Worker's memory is per instance, so those belong to a Cloudflare rate
// limiting rule.
import { DurableObject } from "cloudflare:workers"
import { Context, Deferred, Effect } from "effect"
import { b64u, identityOf } from "./auth"
import { CALENDAR_WEBHOOK, CloudLimited, CloudUnsigned, CloudUpstream } from "@zorel/contracts/cloud"
import { CLOUD_LIMITS, type CloudAction, CloudConfig, calendarNotice, cloudHandler, GoogleClient, googleClientOver, isCloudPath, Limiter } from "./cloud"
import { type Bytes, decodeFrame, encodeFrame, Kind, keyOf, newId } from "./protocol"

export const LIMITS = {
  requestTimeoutMs: 60_000, // a server that doesn't answer a request in this long gives 504
  maxBody: 24 * 1024 * 1024, // bytes of one request (attachments are up to 20 MB, plus the seal)
  maxMessage: 8 * 1024 * 1024, // bytes of one phone socket message
  maxPending: 64 // requests waiting on one server; more gives 503 "busy"
}
const AUTH_MS = 10_000 // a server connection that hasn't signed in by then is closed
const SERVER_ID = /^[A-Za-z0-9_-]{43}$/ // a SHA-256 fingerprint, base64url, as devices.ts writes it

// What the socket remembers across hibernation: a server's sign-in state, or a phone's channel.
type Attachment = { readonly role: "server"; readonly expect: string; readonly nonce: string; readonly noticeOnly?: boolean; readonly id?: string; readonly authUntil?: number } | { readonly role: "phone"; readonly channel: string }

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  // Optional overrides of LIMITS (tests use them to stay fast; production leaves them unset).
  REQUEST_TIMEOUT_MS?: string
  REQUEST_MAX_BODY?: string
  PHONE_MAX_MESSAGE?: string
  // The Google broker (specs/051-zorel-cloud, section 3). The client's secret and the state keys are Workers Secrets, never in the repository.
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  STATE_KEY?: string
  STATE_KEY_PREVIOUS?: string
  CLOUD_REDIRECT_URI?: string // default https://zorel.dev/oauth/google
  GOOGLE_TOKEN_URL?: string // tests only: a fake Google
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

type Answer = { readonly status: number; readonly body?: Bytes }
type SignedUse = { readonly at: number; readonly nonce: string; readonly expires: number }
const keepEarlierAlarm = async (storage: DurableObjectStorage | DurableObjectTransaction, at: number) => {
  const scheduled = await storage.getAlarm()
  if (scheduled === null || scheduled > at) await storage.setAlarm(at)
}
const run = <A>(effect: Effect.Effect<A>): Promise<A> => Effect.runPromise(effect)

export class Room extends DurableObject<Env> {
  // Requests waiting on the server's answer, by request id. Lives while the room is awake; a request in flight keeps it awake.
  private readonly pending = new Map<string, Deferred.Deferred<Answer>>()
  private limits() {
    const env = this.env
    return {
      requestTimeoutMs: num(env.REQUEST_TIMEOUT_MS, LIMITS.requestTimeoutMs),
      maxBody: num(env.REQUEST_MAX_BODY, LIMITS.maxBody),
      maxMessage: num(env.PHONE_MAX_MESSAGE, LIMITS.maxMessage),
      maxPending: LIMITS.maxPending
    }
  }

  override fetch(request: Request): Promise<Response> {
    const route = request.headers.get("x-route")
    if (route === "register") return run(this.register(request.headers.get("x-server-id") ?? "", new URL(request.url).searchParams.get("notices") === "1"))
    if (route === "msg") return run(this.forward(request))
    if (route === "ws") return run(this.openPhone())
    if (route === "limit") return run(this.limit(request))
    if (route === "notice") return run(this.notice(request))
    return Promise.resolve(text("not found", 404))
  }

  // Keep the signed-request quota and consumed nonces together across Durable Object restarts.
  private limit(request: Request) {
    const action = request.headers.get("x-action") as CloudAction | null
    if (!action || !Object.hasOwn(CLOUD_LIMITS, action)) return Effect.succeed(text("unknown action", 400))
    const { max, windowMs } = CLOUD_LIMITS[action]
    const nonce = request.headers.get("x-nonce")
    const expires = Number(request.headers.get("x-expires"))
    return Effect.promise(() => this.ctx.storage.transaction(async (txn) => {
      const now = Date.now()
      const key = `signed:${action}`
      const saved = await txn.get<ReadonlyArray<SignedUse>>(key)
      const seen = (saved ?? []).filter(({ at }) => now - at < windowMs)
      if (!nonce || !Number.isFinite(expires) || expires < now || seen.some((entry) => entry.nonce === nonce && entry.expires >= now)) {
        return new Response(null, { status: 401 })
      }
      if (seen.length >= max) {
        const wait = Math.max(1, Math.ceil(((seen[0]?.at ?? now) + windowMs - now) / 1000))
        return new Response(null, { status: 429, headers: { "retry-after": String(wait) } })
      }
      await txn.put(key, [...seen, { at: now, nonce, expires }])
      await keepEarlierAlarm(txn, now + windowMs)
      return new Response(null, { status: 204 })
    }))
  }

  // A server's outbound socket: it gets a nonce, and must sign it with its identity key before anything else.
  private register(expect: string, noticeOnly: boolean) {
    return Effect.promise(async () => {
      const pair = new WebSocketPair()
      const client = pair[0]
      const server = pair[1]
      const authUntil = Date.now() + AUTH_MS
      const nonce = b64u(crypto.getRandomValues(new Uint8Array(32)))
      this.ctx.acceptWebSocket(server, [noticeOnly ? "notices" : "server"])
      server.serializeAttachment({ role: "server", expect, nonce, noticeOnly, authUntil } satisfies Attachment)
      server.send(JSON.stringify({ t: "hello", nonce }))
      await this.ctx.storage.transaction((txn) => keepEarlierAlarm(txn, authUntil))
      return new Response(null, { status: 101, webSocket: client })
    })
  }

  // One phone request: its body goes to the server as a REQUEST frame; the answer comes back as the response.
  private forward(request: Request) {
    return Effect.gen({ self: this }, function* () {
      const server = this.signedServer()
      if (!server) return text("server not connected", 503)
      if (Number(request.headers.get("content-length") ?? 0) > this.limits().maxBody) return text("too large", 413)
      const body = new Uint8Array(yield* Effect.promise(() => request.arrayBuffer()))
      if (body.byteLength > this.limits().maxBody) return text("too large", 413)
      if (this.pending.size >= this.limits().maxPending) return text("busy", 503)
      const id = newId()
      const key = keyOf(id)
      const answered = yield* Deferred.make<Answer>()
      this.pending.set(key, answered)
      server.send(encodeFrame(id, Kind.REQUEST, body))
      const answer = yield* Deferred.await(answered).pipe(
        Effect.timeoutOption(this.limits().requestTimeoutMs),
        Effect.map((o) => (o._tag === "Some" ? o.value : { status: 504 })),
        Effect.ensuring(Effect.sync(() => this.pending.delete(key)))
      )
      return answer.status === 200 && answer.body ? bytesResponse(answer.body) : text(answer.status === 504 ? "no answer in time" : "server offline", answer.status)
    })
  }

  // Ends a waiting request with `answer` (a RESPONSE frame, or the server leaving).
  private settle(key: string, answer: Answer) {
    const waiting = this.pending.get(key)
    if (waiting) Deferred.doneUnsafe(waiting, Effect.succeed(answer))
  }

  // A phone's socket: the server learns a channel opened, and every message the phone sends goes to it on that channel.
  private openPhone() {
    return Effect.sync(() => {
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
    })
  }

  // The cloud's notice for this server (specs/051-zorel-cloud, section 4): one NOTICE frame with the body as its payload.
  // Not reachable from outside: no public path maps to this route, only the Worker's own code calls the room with it.
  private notice(request: Request) {
    return Effect.gen({ self: this }, function* () {
      const server = this.signedServers("notices")[0] ?? this.signedServer()
      if (!server) return new Response(null, { status: 204, headers: { "x-delivered": "0" } }) // not connected: dropped, nothing kept
      server.send(encodeFrame(newId(), Kind.NOTICE, new Uint8Array(yield* Effect.promise(() => request.arrayBuffer()))))
      return new Response(null, { status: 204, headers: { "x-delivered": "1" } })
    })
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const a = attachOf(ws)
    if (!a) return Promise.resolve(ws.close(1011, "no state"))
    return run(a.role === "server" ? this.fromServer(ws, a, message) : Effect.sync(() => this.fromPhone(ws, a, message)))
  }

  private fromServer(ws: WebSocket, a: Extract<Attachment, { role: "server" }>, message: string | ArrayBuffer) {
    return Effect.gen({ self: this }, function* () {
      if (a.id === undefined) {
        if (a.authUntil !== undefined && Date.now() >= a.authUntil) return ws.close(4408, "not signed in in time")
        // Not signed in yet: the first message must be the signed nonce, from the key whose fingerprint is this room's name.
        const auth = typeof message === "string" ? parseAuth(message) : undefined
        const id = auth ? yield* identityOf(a.nonce, auth.jwk, auth.sig) : undefined
        if (!id || id !== a.expect) return ws.close(4401, "not the server's key")
        for (const other of this.ctx.getWebSockets(a.noticeOnly ? "notices" : "server")) if (other !== ws) other.close(4000, "replaced by a newer connection")
        ws.serializeAttachment({ role: "server", expect: a.expect, nonce: a.nonce, id } satisfies Attachment)
        console.log(`server ${id.slice(0, 8)} connected`)
        return ws.send(JSON.stringify({ t: "ok", id }))
      }
      if (a.noticeOnly || typeof message === "string") return
      const frame = decodeFrame(new Uint8Array(message))
      if (!frame) return
      if (frame.kind === Kind.RESPONSE) this.settle(frame.key, { status: 200, body: frame.payload.slice() })
      else if (frame.kind === Kind.DOWN) this.phoneOn(frame.key)?.send(frame.payload.slice())
      else if (frame.kind === Kind.CLOSE) this.phoneOn(frame.key)?.close(1000, "closed by the server")
    })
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

  override webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    return run(
      Effect.sync(() => {
        const a = attachOf(ws)
        if (a?.role === "phone") {
          this.signedServer()?.send(encodeFrame(bytesOfKey(a.channel), Kind.CLOSE))
        } else if (a?.role === "server" && !a.noticeOnly && a.id !== undefined && !this.signedServers().some((s) => s !== ws)) {
          // The server's last connection went: its requests fail, and its phones are told why.
          for (const key of [...this.pending.keys()]) this.settle(key, { status: 503 })
          for (const phone of this.ctx.getWebSockets("phone")) phone.close(1012, "server went away")
          console.log(`server ${a.id.slice(0, 8)} left`)
        }
        try {
          ws.close(code, reason)
        } catch {
          // already closed
        }
      })
    )
  }

  override async alarm(): Promise<void> {
    const now = Date.now()
    const authDeadlines: number[] = []
    for (const ws of [...this.ctx.getWebSockets("server"), ...this.ctx.getWebSockets("notices")]) {
      const attachment = attachOf(ws)
      if (attachment?.role !== "server" || attachment.id !== undefined) continue
      if (attachment.authUntil === undefined || attachment.authUntil <= now) ws.close(4408, "not signed in in time")
      else authDeadlines.push(attachment.authUntil)
    }
    await this.ctx.storage.transaction(async (txn) => {
      const deadlines = [...authDeadlines]
      for (const action of Object.keys(CLOUD_LIMITS) as CloudAction[]) {
        const key = `signed:${action}`
        const last = (await txn.get<ReadonlyArray<SignedUse>>(key))?.at(-1)
        if (!last) continue
        const expire = last.at + CLOUD_LIMITS[action].windowMs
        if (expire <= now) await txn.delete(key)
        else deadlines.push(expire)
      }
      if (deadlines.length) await keepEarlierAlarm(txn, Math.min(...deadlines))
    })
  }

  private signedServers(tag = "server"): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((ws) => {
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

// The relay's routes, as an Effect: what a server or phone asked for, sent to the room named by the server's id. (Not an
// HttpRouter: a WebSocket upgrade answers 101 with a `webSocket`, which an HttpServerResponse can't carry.)
const relayRoute = (request: Request, env: Env) =>
  Effect.promise(async () => {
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
  })

// The cloud API, built once per isolate over this Worker's bindings. Not configured (no secrets set): it refuses, it never guesses.
let cloud: ReturnType<typeof cloudHandler> | undefined
const cloudOf = (env: Env) =>
  (cloud ??= cloudHandler(
    Context.make(CloudConfig, {
      googleClientId: env.GOOGLE_CLIENT_ID ?? "",
      googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
      stateKeys: [env.STATE_KEY, env.STATE_KEY_PREVIOUS].filter((k): k is string => !!k && k.length >= 32),
      redirectUri: env.CLOUD_REDIRECT_URI ?? "https://zorel.dev/oauth/google",
      now: Date.now
    }).pipe(
      Context.add(Limiter, {
        take: (id: string, action: CloudAction, nonce: string, expires: number) =>
          Effect.tryPromise({
            try: () => env.ROOM.get(env.ROOM.idFromName(id)).fetch("http://room/limit", {
              headers: { "x-route": "limit", "x-action": action, "x-nonce": nonce, "x-expires": String(expires) }
            }),
            catch: () => new CloudUpstream({ message: "request verification unavailable" })
          }).pipe(Effect.flatMap((res): Effect.Effect<void, CloudLimited | CloudUnsigned | CloudUpstream> => {
            if (res.status === 204) return Effect.void
            if (res.status === 401) return Effect.fail(new CloudUnsigned({ message: "the request is expired or was already accepted" }))
            if (res.status === 429) return Effect.fail(new CloudLimited({ message: "too many requests", retryAfter: Number(res.headers.get("retry-after") ?? 60) }))
            return Effect.fail(new CloudUpstream({ message: "request verification unavailable" }))
          }))
      }),
      Context.add(GoogleClient, googleClientOver(fetch, env.GOOGLE_TOKEN_URL))
    )
  ))

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const path = new URL(request.url).pathname
    if (path === CALENDAR_WEBHOOK) {
      const keys = [env.STATE_KEY, env.STATE_KEY_PREVIOUS].filter((key): key is string => !!key && key.length >= 32)
      return calendarNotice(request, keys, (server, id) =>
        env.ROOM.get(env.ROOM.idFromName(server)).fetch("http://room/notice", {
          method: "POST",
          headers: { "x-route": "notice" },
          body: JSON.stringify({ kind: "calendar", ref: id })
        }))
    }
    if (!isCloudPath(path)) return run(relayRoute(request, env))
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.STATE_KEY) return Promise.resolve(text("not configured", 503))
    return cloudOf(env)
      .handler(request)
      .then(async (res) => {
        if (res.status !== 429) return res
        // The error carries its wait in the body; the standard header says it too.
        const wait = ((await res.clone().json().catch(() => ({}))) as { retryAfter?: number }).retryAfter
        return wait ? new Response(res.body, { status: 429, headers: { ...Object.fromEntries(res.headers), "retry-after": String(wait) } }) : res
      })
  }
} satisfies ExportedHandler<Env>

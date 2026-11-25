// The relay (specs/021-mobile-app/relay.md). A server keeps one outbound WebSocket open to it; a phone reaches that server
// through /s/<id>/msg (one request, one answer) or /s/<id>/ws (a socket). The relay carries their bytes as opaque
// frames, keeps no database and no secret, and logs ids and counts, never a payload.
import { b64u, verifyServer } from "./auth.ts"
import { type Bytes, decodeFrame, encodeFrame, Kind, keyOf, newId } from "./protocol.ts"

export type Limits = {
  readonly requestTimeoutMs: number // a server that doesn't answer a request in this long gives 504
  readonly maxBody: number // bytes of one request (attachments are up to 20 MB, plus the seal)
  readonly maxMessage: number // bytes of one phone socket message
  readonly maxPending: number // requests waiting on one server; more gives 503 "busy"
  readonly perMinute: number // requests per address per minute on /s/*; more gives 429
}
export const LIMITS: Limits = { requestTimeoutMs: 60_000, maxBody: 24 * 1024 * 1024, maxMessage: 8 * 1024 * 1024, maxPending: 64, perMinute: 600 }

const AUTH_MS = 10_000 // a server connection that hasn't signed in by now is closed
const WINDOW_MS = 60_000
// The socket's own ceiling, checked by Bun before any of our limits: above every limit, so those give the real answer.
const FRAME_CEILING = 32 * 1024 * 1024

type Data = { role: "server"; nonce?: string | undefined; conn?: ServerConn | undefined } | { role: "phone"; serverId: string; channel?: Bytes | undefined }
type ServerConn = {
  readonly id: string
  readonly socket: Bun.ServerWebSocket<Data>
  readonly pending: Map<string, (status: number, body?: Bytes) => void> // request id → its answer
  readonly channels: Map<string, Bun.ServerWebSocket<Data>> // channel id → the phone's socket
}

const text = (message: string, status: number) => new Response(message, { status, headers: { "cache-control": "no-store" } })
const bytesOf = (body: Bytes) => new Response(body,{ headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } })
const parseAuth = (raw: string): { jwk: JsonWebKey; sig: string } | undefined => {
  try {
    const m = JSON.parse(raw)
    return m.t === "auth" && typeof m.sig === "string" && typeof m.jwk === "object" && m.jwk !== null ? { jwk: m.jwk, sig: m.sig } : undefined
  } catch {
    return undefined
  }
}

export function createRelay(limits: Limits = LIMITS, log: (line: string) => void = (line) => console.log(line)) {
  const servers = new Map<string, ServerConn>()
  // ponytail: one entry per address, never pruned; prune when addresses pile up
  const windows = new Map<string, { start: number; count: number }>()

  const within = (ip: string): boolean => {
    const now = Date.now()
    const w = windows.get(ip)
    if (!w || now - w.start >= WINDOW_MS) {
      windows.set(ip, { start: now, count: 1 })
      return true
    }
    w.count++
    return w.count <= limits.perMinute
  }

  // One request: the body goes to the server as a REQUEST frame; the answer (or a timeout, or the server's leaving)
  // comes back as the response.
  async function forward(conn: ServerConn, req: Request): Promise<Response> {
    if (Number(req.headers.get("content-length") ?? 0) > limits.maxBody) return text("too large", 413)
    const body = new Uint8Array(await req.arrayBuffer())
    if (body.byteLength > limits.maxBody) return text("too large", 413)
    if (conn.pending.size >= limits.maxPending) return text("busy", 503)
    const id = newId()
    const key = keyOf(id)
    let timer: ReturnType<typeof setTimeout> | undefined
    const answer = new Promise<Response>((resolve) => {
      const finish = (status: number, bytes?: Bytes) => {
        clearTimeout(timer)
        conn.pending.delete(key)
        resolve(status === 200 && bytes ? bytesOf(bytes) : text(status === 504 ? "no answer in time" : "server offline", status))
      }
      timer = setTimeout(() => finish(504), limits.requestTimeoutMs)
      conn.pending.set(key, finish)
    })
    conn.socket.send(encodeFrame(id, Kind.REQUEST, body))
    return answer
  }

  async function fetch(req: Request, server: Bun.Server<Data>): Promise<Response | undefined> {
    const url = new URL(req.url)
    if (url.pathname === "/register") return server.upgrade(req, { data: { role: "server" } }) ? undefined : text("upgrade required", 426)
    const match = /^\/s\/([\w-]+)\/(msg|ws)$/.exec(url.pathname)
    if (!match) return text("not found", 404)
    if (!within(server.requestIP(req)?.address ?? "unknown")) return text("slow down", 429)
    const [, serverId = "", route = ""] = match
    const conn = servers.get(serverId)
    if (!conn) return text("server not connected", 503)
    if (route === "ws") return server.upgrade(req, { data: { role: "phone", serverId } }) ? undefined : text("upgrade required", 426)
    return forward(conn, req)
  }

  // A server's socket: first it signs the nonce it was sent, then it carries answers and messages as binary frames.
  async function fromServer(ws: Bun.ServerWebSocket<Data>, raw: string | Uint8Array): Promise<void> {
    const data = ws.data
    if (data.role !== "server") return
    if (!data.conn) {
      const auth = typeof raw === "string" ? parseAuth(raw) : undefined
      const id = auth && data.nonce ? await verifyServer(data.nonce, auth.jwk, auth.sig) : undefined
      if (!id) return ws.close(4401, "not the server's key")
      data.nonce = undefined
      servers.get(id)?.socket.close(4000, "replaced by a newer connection")
      const conn: ServerConn = { id, socket: ws, pending: new Map(), channels: new Map() }
      servers.set(id, conn)
      data.conn = conn
      log(`server ${id.slice(0, 8)} connected`)
      ws.send(JSON.stringify({ t: "ok", id }))
      return
    }
    if (typeof raw === "string") return
    const frame = decodeFrame(raw)
    if (!frame) return
    if (frame.kind === Kind.RESPONSE) return data.conn.pending.get(frame.key)?.(200, frame.payload.slice())
    if (frame.kind === Kind.DOWN) return void data.conn.channels.get(frame.key)?.send(frame.payload.slice())
    if (frame.kind === Kind.CLOSE) {
      const phone = data.conn.channels.get(frame.key)
      data.conn.channels.delete(frame.key)
      phone?.close(1000, "closed by the server")
    }
  }

  // A phone's socket: binary messages go to the server as UP frames, on the channel the relay opened for it.
  function fromPhone(ws: Bun.ServerWebSocket<Data>, raw: string | Uint8Array): void {
    const data = ws.data
    if (data.role !== "phone") return
    const conn = servers.get(data.serverId)
    if (typeof raw === "string") ws.close(1003, "binary only")
    else if (raw.byteLength > limits.maxMessage) ws.close(1009, "message too big")
    else if (!conn || !data.channel) ws.close(1013, "server not connected")
    else conn.socket.send(encodeFrame(data.channel, Kind.UP, new Uint8Array(raw)))
  }

  const websocket: Bun.WebSocketHandler<Data> = {
    maxPayloadLength: FRAME_CEILING,
    open(ws) {
      const data = ws.data
      if (data.role === "server") {
        data.nonce = b64u(crypto.getRandomValues(new Uint8Array(32)))
        ws.send(JSON.stringify({ t: "hello", nonce: data.nonce }))
        setTimeout(() => {
          if (!data.conn) ws.close(4408, "not signed in in time")
        }, AUTH_MS).unref()
        return
      }
      const conn = servers.get(data.serverId)
      if (!conn) return ws.close(1013, "server not connected")
      const channel = newId()
      data.channel = channel
      conn.channels.set(keyOf(channel), ws)
      conn.socket.send(encodeFrame(channel, Kind.OPEN))
    },
    message(ws, raw) {
      if (ws.data.role === "server") return void fromServer(ws, raw)
      fromPhone(ws, raw)
    },
    close(ws) {
      const data = ws.data
      if (data.role === "server") {
        const conn = data.conn
        if (!conn) return
        if (servers.get(conn.id) === conn) servers.delete(conn.id)
        for (const finish of conn.pending.values()) finish(503)
        for (const phone of conn.channels.values()) phone.close(1012, "server went away")
        conn.channels.clear()
        log(`server ${conn.id.slice(0, 8)} left`)
        return
      }
      const conn = servers.get(data.serverId)
      if (conn && data.channel) {
        conn.channels.delete(keyOf(data.channel))
        conn.socket.send(encodeFrame(data.channel, Kind.CLOSE))
      }
    }
  }

  return { fetch, websocket }
}

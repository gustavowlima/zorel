// The browser's Transport (spec 036 D10, spec 037): fetch with the session cookie, and one WebSocket to /rpc that speaks
// Effect's RPC envelope in JSON, exactly as the Rust client does (crates/zorel-wire/src/rpc.rs):
//   up:   {_tag:"Request", id, tag, payload, headers:[]} · {_tag:"Ack", requestId} after each chunk · {_tag:"Interrupt",
//         requestId} · {_tag:"Ping"}
//   down: {_tag:"Chunk", requestId, values} · {_tag:"Exit", requestId, exit:{_tag:"Success",value}|{_tag:"Failure",cause}}
// The cookie is HttpOnly (the page never reads it); a state-changing request carries `x-zorel-csrf: 1`; a 401 (or a socket
// the engine closes with 4401) means the session ended: the page goes to the engine's /login. Streams survive a dropped
// socket: it reconnects with backoff and asks for each live stream again (the engine starts every stream with a snapshot).
import type { Method, RpcTag, Transport } from "./client"

/** The status line the transport writes when the engine sent no reason (`404 Not Found`): not something a person can act on. */
export const isStatusLine = (message: string): boolean => /^\d{3} /.test(message)

/** The part of a browser WebSocket this file uses (a test passes a fake). */
export interface SocketLike {
  readonly readyState: number
  binaryType?: string
  onopen: ((event: unknown) => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  onerror?: ((event: unknown) => void) | null
  send(data: string): void
  close(code?: number): void
}
export type SocketFactory = (url: string) => SocketLike

export interface WebTransportOptions {
  fetch?: typeof fetch
  socket?: SocketFactory
  /** The engine's origin as the page sees it (default `location.origin`). */
  origin?: string
  /** The session ended: go to the engine's login page (default `location.assign("/login")`). */
  onUnauthorized?: () => void
  /** The socket is back after a drop: what changed meanwhile was not told, so the lists on screen are read again. */
  onReconnect?: () => void
  backoff?: { first: number; max: number }
  pingEvery?: number
  /** How long `wake` waits for the engine to answer before it takes the socket for dead. */
  answerWithin?: number
}

export interface WebTransport extends Transport {
  /** A request with the cookie and CSRF header added, for the shell's non-JSON routes (upload, download). */
  raw(method: Method, path: string, init?: { body?: BodyInit; headers?: Record<string, string> }): Promise<Response>
  /** The ws(s) address of an engine path on this origin (`/api/terminals`, `/api/browser`). */
  socketUrl(path: string): string
  /** The session ended (a 401 or a socket closed with 4401): the page goes to /login. */
  unauthorized(): void
  /** The page is back in sight (a phone froze it, the network changed): a dropped socket reconnects now, not at the end of
   * its wait, and one that only looks open is found out and replaced. */
  wake(): void
  /** Closes the RPC socket and stops reconnecting (tests, sign-out). */
  close(): void
}

const OPEN = 1
export const UNAUTHORIZED_CLOSE = 4401

const wsOf = (origin: string, path: string) => `${origin.replace(/^http/, "ws")}${path}`

interface Call {
  resolve(value: unknown): void
  reject(error: Error): void
}
interface Live {
  tag: RpcTag
  payload: unknown
  onItem(item: unknown): void
}

/** An RPC failure carries the engine's encoded error as JSON text, like `engine_rpc` does (the client parses it). */
const failure = (cause: unknown): Error => {
  const first = Array.isArray(cause) ? (cause[0] as { _tag?: string; error?: unknown } | undefined) : undefined
  return new Error(JSON.stringify(first?._tag === "Fail" ? first.error : (first ?? null)))
}

export function createWebTransport(options: WebTransportOptions = {}): WebTransport {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const origin = options.origin ?? globalThis.location?.origin ?? ""
  const unauthorized = options.onUnauthorized ?? (() => globalThis.location.assign("/login"))
  const makeSocket: SocketFactory = options.socket ?? ((url) => new WebSocket(url) as unknown as SocketLike)
  const { first: BACKOFF_FIRST, max: BACKOFF_MAX } = options.backoff ?? { first: 500, max: 10_000 }
  const pingEvery = options.pingEvery ?? 20_000
  const answerWithin = options.answerWithin ?? 3_000

  async function raw(method: Method, path: string, init: { body?: BodyInit; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...init.headers }
    if (method !== "GET") headers["x-zorel-csrf"] = "1"
    const response = await doFetch(`${origin}${path}`, { method, headers, body: init.body, credentials: "same-origin", redirect: "manual" })
    if (response.status === 401) {
      unauthorized()
      throw new Error(JSON.stringify({ error: "unauthorized" }))
    }
    return response
  }

  const request: Transport["request"] = async (method, path, body) => {
    const sends = body !== undefined && body !== null
    const response = await raw(method, path, { body: sends ? JSON.stringify(body) : undefined, headers: sends ? { "content-type": "application/json" } : undefined })
    const text = await response.text()
    // A failure is the engine's JSON body as text (or its status line), as `engine_request` answers.
    // A proxy in front of an engine that is out of reach answers in its own words or a page of HTML: only the status says it.
    const proxy = response.status >= 502 && response.status <= 504 && !text.startsWith("{")
    if (!response.ok) throw new Error((!proxy && text) || `${response.status} ${response.statusText}`)
    return text === "" ? null : (JSON.parse(text) as unknown)
  }

  // ---- RPC socket ----
  let socket: SocketLike | undefined
  let isOpen = false
  let closed = false
  let everOpened = false
  let heard = 0 // counts what came from the engine, its answer to a ping included
  let nextId = 0
  let backoff = BACKOFF_FIRST
  let retry: ReturnType<typeof setTimeout> | undefined
  let ping: ReturnType<typeof setInterval> | undefined
  const calls = new Map<string, Call>()
  const streams = new Map<string, Live>()
  const waiting: string[] = []
  // Streams whose socket dropped: asked for again, under new ids, when the next one opens.
  let lost: Live[] = []

  const send = (frame: object) => {
    const text = JSON.stringify(frame)
    if (socket && isOpen) socket.send(text)
    else waiting.push(text)
  }
  const ask = (id: string, tag: string, payload: unknown) => send({ _tag: "Request", id, tag, payload: payload ?? null, headers: [] })

  function route(m: { _tag?: string; requestId?: unknown; values?: unknown[]; exit?: { _tag?: string; value?: unknown; cause?: unknown } }) {
    if (m.requestId === undefined || m.requestId === null) return
    const id = String(m.requestId)
    if (m._tag === "Chunk") {
      const live = streams.get(id)
      if (!live) return
      for (const value of m.values ?? []) live.onItem(value)
      send({ _tag: "Ack", requestId: id })
    } else if (m._tag === "Exit") {
      const ok = m.exit?._tag === "Success"
      const call = calls.get(id)
      if (call) {
        calls.delete(id)
        if (ok) call.resolve(m.exit?.value)
        else call.reject(failure(m.exit?.cause))
      } else if (streams.delete(id) && !ok) console.warn(`rpc: a stream ended: ${failure(m.exit?.cause).message}`)
    }
  }

  function connect() {
    if (closed || socket) return
    const ws = makeSocket(wsOf(origin, "/rpc"))
    socket = ws
    ws.onopen = () => {
      heard++
      isOpen = true
      const back = everOpened
      everOpened = true
      backoff = BACKOFF_FIRST
      for (const live of lost.splice(0)) {
        const id = String(++nextId)
        streams.set(id, live)
        ask(id, live.tag, live.payload)
      }
      for (const text of waiting.splice(0)) ws.send(text)
      if (back) options.onReconnect?.()
      ping = setInterval(() => ws.send(JSON.stringify({ _tag: "Ping" })), pingEvery)
    }
    ws.onmessage = (event) => {
      heard++
      if (typeof event.data !== "string") return
      let message: unknown
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      // The JSON serialization may batch several messages in an array.
      for (const m of Array.isArray(message) ? message : [message]) route(m as never)
    }
    ws.onclose = (event) => ended(event.code)
  }

  function ended(code: number) {
    const opened = isOpen
    socket = undefined
    isOpen = false
    clearInterval(ping)
    waiting.length = 0
    lost.push(...streams.values())
    streams.clear()
    for (const call of calls.values()) call.reject(new Error("lost the connection to the engine"))
    calls.clear()
    if (closed) return
    if (code === UNAUTHORIZED_CLOSE) return unauthorized()
    // A socket that never opened may have been refused for want of a session: the cookie's state is one request away.
    if (!opened && !everOpened) void raw("GET", "/api/web/session").catch(() => {})
    if (lost.length > 0) {
      retry = setTimeout(connect, backoff)
      backoff = Math.min(Math.max(backoff * 2, BACKOFF_FIRST), BACKOFF_MAX)
    }
  }

  const rpc: Transport["rpc"] = (tag, payload) =>
    new Promise((resolve, reject) => {
      const id = String(++nextId)
      calls.set(id, { resolve, reject })
      connect()
      ask(id, tag, payload)
    })

  const stream: Transport["stream"] = (tag, payload, onItem) => {
    const id = String(++nextId)
    const live: Live = { tag, payload, onItem }
    streams.set(id, live)
    connect()
    ask(id, tag, payload)
    return () => {
      // The id changes on a reconnect: find this stream by identity.
      lost = lost.filter((l) => l !== live)
      for (const [current, l] of streams) {
        if (l !== live) continue
        streams.delete(current)
        // A request still waiting for the socket never needs to go out; one that went out is interrupted.
        const at = waiting.findIndex((text) => (JSON.parse(text) as { id?: string }).id === current)
        if (at >= 0) waiting.splice(at, 1)
        else if (isOpen) send({ _tag: "Interrupt", requestId: current })
      }
    }
  }

  return {
    request,
    rpc,
    stream,
    raw,
    socketUrl: (path) => wsOf(origin, path),
    unauthorized,
    wake() {
      if (closed) return
      if (!socket) {
        if (lost.length === 0) return
        clearTimeout(retry)
        backoff = BACKOFF_FIRST
        return connect()
      }
      const [asked, before] = [socket, heard]
      if (isOpen) asked.send(JSON.stringify({ _tag: "Ping" }))
      setTimeout(() => {
        if (closed || socket !== asked || heard !== before) return
        // Its own close may take a minute to be told: it is over for us now.
        asked.onopen = asked.onmessage = asked.onclose = null
        asked.close()
        backoff = 0
        ended(1006)
      }, answerWithin)
    },
    close() {
      closed = true
      clearTimeout(retry)
      clearInterval(ping)
      socket?.close()
    }
  }
}

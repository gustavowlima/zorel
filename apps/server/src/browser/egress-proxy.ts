// The only way out of a team server's browser: a SOCKS5 proxy on loopback that resolves each name once, refuses what is
// not public (browser-guard.ts) and connects to the address it checked. Chromium sends it every connection, so a
// redirect, a WebSocket or a name that answers something else the second time is judged like the first request.
// One exception, given by whoever starts it: this machine's own ports that `local` answers for (a preview Zorel started).
// Nothing here reads what passes: one connection, one destination, bytes both ways.
import type { Socket } from "bun"
import { Effect } from "effect"
import { publicAddresses, Refused, type Resolve } from "./browser-guard"
import { scopedFork } from "#server/lib/scoped-run"

const DIAL_MS = 10_000
const HEAD_MAX = 1024 // a greeting and a request are far smaller
// SOCKS5 (RFC 1928): the request's address kinds, and the answers.
const V4 = 1
const NAME = 3
const V6 = 4
const OK = 0
const FAILED = 1
const NOT_ALLOWED = 2
const answer = (code: number) => Uint8Array.of(5, code, 0, V4, 0, 0, 0, 0, 0, 0)

/** One end of a connection: what it couldn't take yet waits, and the other end stops sending meanwhile. */
interface End {
  socket?: Socket<End>
  other?: End
  waiting: Uint8Array[]
  ending: boolean
  /** The bytes from the browser until its request is whole; undefined once it passes bytes on. */
  head?: Uint8Array | undefined
}

const push = (end: End) => {
  while (end.waiting.length) {
    const chunk = end.waiting[0]!
    const wrote = Math.max(0, end.socket?.write(chunk) ?? 0)
    if (wrote < chunk.length) {
      end.waiting[0] = chunk.subarray(wrote)
      return void end.other?.socket?.pause()
    }
    end.waiting.shift()
  }
  if (end.ending) end.socket?.end()
  else end.other?.socket?.resume()
}
const send = (end: End, chunk: Uint8Array) => {
  end.waiting.push(Uint8Array.from(chunk)) // the socket reuses its buffer
  if (end.waiting.length === 1) push(end)
}
const finish = (end: End | undefined) => {
  if (!end || end.ending) return
  end.ending = true
  if (!end.waiting.length) end.socket?.end()
}

/** The greeting and the request, once both are here: where to, and what came after them. */
export function requestOf(head: Uint8Array): { host: string; port: number; rest: Uint8Array } | "more" | "bad" {
  if (head.length < 2) return "more"
  if (head[0] !== 5) return "bad"
  const at = 2 + head[1]! // past the greeting's methods
  if (head.length < at + 5) return "more"
  if (head[at] !== 5 || head[at + 1] !== 1) return "bad" // only CONNECT
  const kind = head[at + 3]
  const from = kind === NAME ? at + 5 : at + 4
  const size = kind === V4 ? 4 : kind === V6 ? 16 : kind === NAME ? head[at + 4]! : 0
  if (!size) return "bad"
  if (head.length < from + size + 2) return "more"
  const bytes = head.subarray(from, from + size)
  const host =
    kind === NAME ? new TextDecoder().decode(bytes) : kind === V4 ? bytes.join(".") : Array.from({ length: 8 }, (_, i) => ((bytes[i * 2]! << 8) | bytes[i * 2 + 1]!).toString(16)).join(":")
  return { host, port: (head[from + size]! << 8) | head[from + size + 1]!, rest: head.subarray(from + size + 2) }
}

const ends = {
  data: (socket: Socket<End>, chunk: Uint8Array) => void (socket.data.other && send(socket.data.other, chunk)),
  drain: (socket: Socket<End>) => push(socket.data),
  close: (socket: Socket<End>) => finish(socket.data.other),
  error: (socket: Socket<End>) => finish(socket.data.other)
}

export type Dial = (address: string, port: number, browser: End) => Effect.Effect<End, unknown>
/** A connection to one address, its bytes passed to and from the browser's. */
export const dial: Dial = (address, port, browser) =>
  Effect.tryPromise(async (signal) => {
    const end: End = { other: browser, waiting: [], ending: false }
    end.socket = await Bun.connect<End>({ hostname: address, port, data: end, socket: ends })
    // It answered after its time, or the proxy closed: nobody holds it, and its end isn't the browser's (another address may have answered).
    if (signal.aborted) {
      delete end.other
      end.socket.end()
    }
    return end
  }).pipe(Effect.timeout(DIAL_MS))

/** Whether a port of this machine may be reached. */
export type LocalPort = (port: number) => Effect.Effect<boolean>
// Said by name or address, never a name that resolves here. A dev server may listen on either.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "0:0:0:0:0:0:0:1"])

const connect = (browser: End, to: { host: string; port: number; rest: Uint8Array }, resolve: Resolve | undefined, dialer: Dial, local: LocalPort | undefined) =>
  Effect.gen(function* () {
    const own = local && LOOPBACK.has(to.host) && (yield* local(to.port))
    const addresses = own ? ["127.0.0.1", "::1"] : yield* publicAddresses(to.host, resolve)
    const site = yield* Effect.firstSuccessOf(addresses.map((a) => dialer(a, to.port, browser)))
    if (browser.ending) return finish(site) // the browser left while it was dialled
    browser.other = site
    send(browser, answer(OK))
    if (to.rest.length) send(site, to.rest)
    browser.socket?.resume()
  }).pipe(
    Effect.catch((e) =>
      Effect.gen(function* () {
        if (e instanceof Refused) yield* Effect.logDebug(`browser: ${to.host} refused, ${e.reason}`)
        send(browser, answer(e instanceof Refused ? NOT_ALLOWED : FAILED))
        finish(browser)
      })
    )
  )

/** The proxy, for as long as its scope lives: the address to give Chromium. `resolve` and `dialer` are replaced in tests. */
export const egressProxy = (resolve?: Resolve, dialer: Dial = dial, allowsHost?: (host: string) => boolean, local?: LocalPort) =>
  Effect.gen(function* () {
    const run = yield* scopedFork
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.listen<End>({
          hostname: "127.0.0.1",
          port: 0,
          socket: {
            ...ends,
            open(socket) {
              socket.data = { socket, waiting: [], ending: false, head: new Uint8Array() }
            },
            data(socket, chunk) {
              const browser = socket.data
              if (browser.head === undefined) return ends.data(socket, chunk)
              const greeted = browser.head.length >= 2 && browser.head.length >= 2 + browser.head[1]!
              browser.head = Buffer.concat([browser.head, chunk])
              // The greeting is answered once it is whole: no password, as only this machine reaches the port.
              if (!greeted && browser.head.length >= 2 && browser.head.length >= 2 + browser.head[1]!) send(browser, Uint8Array.of(5, 0))
              const request = requestOf(browser.head)
              if (request === "more" && browser.head.length < HEAD_MAX) return
              if (typeof request === "string") return finish(browser)
              browser.head = undefined
              socket.pause() // what follows waits for the other end
              run(connect(browser, { ...request, rest: Uint8Array.from(request.rest) }, resolve, dialer, local))
            },
            close(socket) {
              socket.data.ending = true
              finish(socket.data.other)
            }
          }
        })
      ),
      (s) => Effect.sync(() => s.stop(true))
    )
    return `socks5://127.0.0.1:${server.port}`
  })

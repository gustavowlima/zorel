// One live connection to the team's Zorel: effect/rpc over one WebSocket at /rpc, the bearer on the handshake. The
// socket reconnects by itself; the hooks say when it's up or down, so a screen can say "Reconnecting…". A stream the
// drop broke subscribes again, and its next snapshot replaces what the screen held (the server's rule: reconnect =
// subscribe again). close() ends the socket (the app went to the background, or the session is being renewed).
import { type Approval, type ChatEvent, ChatNotFound, type ChatStatus, type ListChanged, ZorelRpc } from "@zorel/contracts/events"
import { Deferred, Effect, Fiber, Layer, Schedule, Stream } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import type { Device } from "./pairing"
import { isRelayDevice, relaySocket } from "./relay"

export type LinkState = "connecting" | "live" | "reconnecting"

// React Native's WebSocket takes handshake headers as a third argument.
type NativeWebSocket = new (url: string, protocols?: string | string[], options?: { headers?: Record<string, string> | undefined }) => Socket.WebSocketLike
const NativeWebSocketLayer = Layer.succeed(Socket.WebSocketConstructor)((url, options) => {
  const o = typeof options === "object" && !Array.isArray(options) ? options : { protocols: options, headers: undefined }
  return new (globalThis.WebSocket as unknown as NativeWebSocket)(url, o.protocols as string | string[] | undefined, { headers: o.headers as Record<string, string> | undefined })
})

// A relay device's socket goes sealed through the relay to /rpc (the only socket made here), with the same headers in its
// open message.
const RelayWebSocketLayer = (d: Device) =>
  Layer.succeed(Socket.WebSocketConstructor)((_url, options) => {
    const headers = typeof options === "object" && !Array.isArray(options) ? (options.headers as Record<string, string> | undefined) : undefined
    return relaySocket(d, "/rpc", { headers: headers ?? {} }) as unknown as Socket.WebSocketLike
  })

const makeClient = RpcClient.make(ZorelRpc)
type Client = Effect.Success<typeof makeClient>

const AGAIN = Schedule.spaced("1 second")

export interface Live {
  readonly send: (payload: { chatId: string; clientId: string; text: string; attachmentIds?: ReadonlyArray<string> }) => Promise<{ readonly turnId: string }>
  // Runs a failed or cut-short reply again.
  readonly retry: (chatId: string, messageId: string) => Promise<unknown>
  readonly interrupt: (chatId: string, turnId?: string) => Promise<void>
  // The open requests of every chat the person sees, and the ones that ended unanswered in the last 24 h.
  readonly approvals: () => Promise<ReadonlyArray<Approval>>
  readonly expired: () => Promise<ReadonlyArray<Approval>>
  // A chat's events, snapshot first; `onGone` when the chat no longer exists (or isn't the person's to see).
  readonly chat: (chatId: string, onEvent: (e: ChatEvent) => void, onGone: () => void) => () => void
  readonly statuses: (onStatus: (s: ChatStatus) => void) => () => void
  readonly changes: (onChange: (c: ListChanged) => void) => () => void
  readonly close: () => void
}

export function connect(d: Device, token: string, onLink: (state: LinkState) => void): Live {
  const ready = Deferred.makeUnsafe<Client>()
  let connected = false
  const hooks = Layer.succeed(RpcClient.ConnectionHooks)({
    onConnect: Effect.sync(() => {
      connected = true
      onLink("live")
    }),
    onDisconnect: Effect.sync(() => onLink(connected ? "reconnecting" : "connecting"))
  })
  const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide(Socket.layerWebSocket(`${d.server.replace(/^http/, "ws")}/rpc`, { headers: { authorization: `Bearer ${token}` } })),
    Layer.provide(isRelayDevice(d) ? RelayWebSocketLayer(d) : NativeWebSocketLayer),
    Layer.provide(RpcSerialization.layerJson),
    Layer.provide(hooks)
  )
  const main = Effect.gen(function* () {
    const client = yield* makeClient
    yield* Deferred.succeed(ready, client)
    return yield* Effect.never
  }).pipe(Effect.scoped, Effect.provide(protocol), Effect.runFork)

  const call = <A, E>(f: (c: Client) => Effect.Effect<A, E>) => Effect.runPromise(Effect.flatMap(Deferred.await(ready), f))
  // A stream that a dropped socket breaks subscribes again a second later, until stopped.
  const follow = <A, E>(open: (c: Client) => Stream.Stream<A, E>, on: (a: A) => void, gone?: (e: E) => boolean) => {
    const fiber = Deferred.await(ready).pipe(
      Effect.flatMap((c) => open(c).pipe(Stream.runForEach((a) => Effect.sync(() => on(a))))),
      Effect.retry({ schedule: AGAIN, while: (e) => !gone?.(e) }),
      Effect.ignore,
      Effect.runFork
    )
    return () => {
      Effect.runFork(Fiber.interrupt(fiber))
    }
  }

  return {
    send: (payload) => call((c) => c.send({ ...payload, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })),
    retry: (chatId, messageId) => call((c) => c.retry({ chatId, messageId })),
    interrupt: (chatId, turnId) => call((c) => c.interrupt(turnId ? { chatId, turnId } : { chatId })),
    approvals: () => call((c) => c.approvals()),
    expired: () => call((c) => c.expiredApprovals()),
    chat: (chatId, onEvent, onGone) =>
      follow(
        (c) => c.subscribeChat({ chatId }),
        onEvent,
        (e) => {
          const notFound = e instanceof ChatNotFound
          if (notFound) onGone()
          return notFound
        }
      ),
    statuses: (onStatus) => follow((c) => c.subscribeStatus(), onStatus),
    // The phone reads lists; the comment-thread changes (ThreadsChanged) share the stream and are not for it.
    changes: (onChange) => follow((c) => c.changes().pipe(Stream.filter((item): item is ListChanged => item.list !== "threads")), onChange),
    close: () => {
      Effect.runFork(Fiber.interrupt(main))
    }
  }
}

// Talking to the paired server, with the same contracts as the web app (packages/contracts): HTTP requests through
// HttpApiClient and live events through effect/rpc over one WebSocket at /rpc. The phone signs in with its device
// session (a bearer token, one hour) instead of the browser's cookie; React Native's WebSocket can send that header
// on the handshake, which a browser's can't. The transport stays one Layer, so a relay can replace it later.
import { Api, type Chat } from "@zorel/contracts"
import { type ChatStatus, ZorelRpc } from "@zorel/contracts/events"
import { Effect, Fiber, Layer, Stream } from "effect"
import { Base64Url } from "effect/encoding"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { getRandomBytes } from "expo-crypto"
import { type Device, type Fetch, openSession, type Session } from "./pairing.ts"

let current: Session | undefined

// A session that still has a minute left, or a new one signed by this phone's key (PairingError "signed_out" when the
// server removed this phone).
export async function session(d: Device): Promise<Session> {
  if (current && current.expiresAt - Date.now() > 60_000) return current
  current = await openSession(d, fetch as unknown as Fetch, Base64Url.encode(getRandomBytes(18)))
  return current
}
export const dropSession = () => {
  current = undefined
}

export const listChats = (d: Device, token: string): Promise<ReadonlyArray<Chat>> =>
  HttpApiClient.make(Api, { baseUrl: d.server, transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)) }).pipe(
    Effect.flatMap((client) => client.chats.list()),
    Effect.provide(FetchHttpClient.layer),
    Effect.runPromise
  )

// React Native's WebSocket takes handshake headers as a third argument.
type NativeWebSocket = new (url: string, protocols?: string | string[], options?: { headers?: Record<string, string> | undefined }) => Socket.WebSocketLike
const NativeWebSocketLayer = Layer.succeed(Socket.WebSocketConstructor)((url, options) => {
  const o = typeof options === "object" && !Array.isArray(options) ? options : { protocols: options, headers: undefined }
  return new (globalThis.WebSocket as unknown as NativeWebSocket)(url, o.protocols as string | string[] | undefined, { headers: o.headers as Record<string, string> | undefined })
})

const rpcProtocol = (d: Device, token: string) =>
  RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide(Socket.layerWebSocket(`${d.server.replace(/^http/, "ws")}/rpc`, { headers: { authorization: `Bearer ${token}` } })),
    Layer.provide(NativeWebSocketLayer),
    Layer.provide(RpcSerialization.layerJson)
  )

// Every visible chat's live state (working, needs you…). Returns a stop function.
export function watchStatus(d: Device, token: string, onStatus: (s: ChatStatus) => void): () => void {
  const fiber = Effect.gen(function* () {
    const client = yield* RpcClient.make(ZorelRpc)
    yield* client.subscribeStatus().pipe(Stream.runForEach((s) => Effect.sync(() => onStatus(s))))
  }).pipe(
    Effect.scoped,
    Effect.provide(rpcProtocol(d, token)),
    Effect.tapCause((cause) => Effect.sync(() => console.warn("zorel: live status stopped", cause))),
    Effect.runFork
  )
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}

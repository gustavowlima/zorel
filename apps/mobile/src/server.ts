// Talking to the team's Zorel, with the same contracts as the web app (packages/contracts): HTTP requests through
// HttpApiClient and live events through effect/rpc over one WebSocket at /rpc (live.ts). The phone signs in with its
// device session (a bearer token, one hour) instead of the browser's cookie; React Native's WebSocket can send that
// header on the handshake, which a browser's can't. The transport stays one Layer, so a relay can replace it later.
import { type Agent, Api, type Chat, type Memory, type Message, type Today } from "@zorel/contracts"
import { Effect, Layer } from "effect"
import { Base64Url } from "effect/encoding"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { getRandomBytes } from "expo-crypto"
import { type Device, type Fetch, openSession, type Session, sameOriginFetch } from "./pairing.ts"

// Every request from the phone (FR-005: never redirected to another origin).
export const http = sameOriginFetch(globalThis.fetch.bind(globalThis))
export const httpCall = http as unknown as Fetch

let current: Session | undefined

// A session that still has a minute left, or a new one signed by this phone's key (PairingError "signed_out" when the
// team removed this phone, "clock" when the phone's clock is off).
export async function session(d: Device): Promise<Session> {
  if (current && current.expiresAt - Date.now() > 60_000) return current
  current = await openSession(d, httpCall, Base64Url.encode(getRandomBytes(18)))
  return current
}
export const dropSession = () => {
  current = undefined
}

const httpLayer = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(http)))
const makeApi = (d: Device, token: string) => HttpApiClient.make(Api, { baseUrl: d.server, transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)) })
type ApiClient = Effect.Success<ReturnType<typeof makeApi>>

// The answer's status when a request failed on one (HttpClientError's reason carries the response).
export const statusOf = (e: unknown): number | undefined => {
  const reason = (e as { reason?: { response?: { status?: unknown } } } | null)?.reason
  return typeof reason?.response?.status === "number" ? reason.response.status : undefined
}

// One request with this phone's session. A 401 mid-session (an expired or revoked bearer) drops the session and signs
// a new one once; a removed phone then fails with PairingError "signed_out".
async function request<A>(d: Device, f: (api: ApiClient) => Effect.Effect<A, unknown>): Promise<A> {
  const once = async () => {
    const s = await session(d)
    return makeApi(d, s.token).pipe(Effect.flatMap(f), Effect.provide(httpLayer), Effect.runPromise)
  }
  try {
    return await once()
  } catch (e) {
    if (statusOf(e) !== 401) throw e
    dropSession()
    return once()
  }
}

export const listChats = (d: Device): Promise<ReadonlyArray<Chat>> => request(d, (api) => api.chats.list())
export const listAgents = (d: Device): Promise<ReadonlyArray<Agent>> => request(d, (api) => api.agents.list())
export const listMessages = (d: Device, chatId: string): Promise<ReadonlyArray<Message>> => request(d, (api) => api.chats.messages({ params: { id: chatId } }))
// The day's brief (routines): what came in since the person last read it.
export const getToday = (d: Device): Promise<Today> => request(d, (api) => api.routines.today())
export const listMemories = (d: Device): Promise<ReadonlyArray<Memory>> => request(d, (api) => api.memories.list())
// Keep a proposed memory, or let one go (Discard, Undo): its state. A phone's session may be refused this (the
// card then says to decide on the computer).
export const setMemoryState = (d: Device, id: string, state: "active" | "forgotten"): Promise<Memory> =>
  request(d, (api) => api.memories.update({ params: { id }, payload: { state } }))

// A new chat with one agent on its own model (Recentes' box): the same call the web's Home makes.
export const createChat = (d: Device, agent: Pick<Agent, "id" | "model">): Promise<Chat> =>
  request(d, (api) => api.chats.create({ payload: { projectId: null, agentIds: [agent.id], model: agent.model } }))

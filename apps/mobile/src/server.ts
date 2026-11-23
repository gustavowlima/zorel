// Talking to the team's Zorel, with the same contracts as the web app (packages/contracts): HTTP requests through
// HttpApiClient and live events through effect/rpc over one WebSocket at /rpc (live.ts). The phone signs in with its
// device session (a bearer token, one hour) instead of the browser's cookie; React Native's WebSocket can send that
// header on the handshake, which a browser's can't. The transport stays one Layer, so a relay can replace it later.
import { type Agent, Api, Attachment, type Chat, type FileDiff, type GitBranch, type GitCommitFile, type GitStatus, MAX_ATTACHMENT_BYTES, type Memory, type Message, type Project, type Routine, type Today, type WorkspaceFile, type WorkStep } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, type DeviceSummary } from "@zorel/contracts/routes"
import { Effect, Layer, Schema } from "effect"
import { Base64Url } from "effect/encoding"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { getRandomBytes } from "expo-crypto"
import { readDevices } from "./devices.ts"
import { type Device, type Fetch, openSession, type Session, sameOriginFetch } from "./pairing.ts"
import { isRelayDevice, relayCall, relayPicture } from "./relay.ts"
import { type Confirmation, signingFetch, statusOf } from "./signed.ts"

// Every request from the phone (FR-005: never redirected to another origin).
export const http = sameOriginFetch(globalThis.fetch.bind(globalThis))
export const httpCall = http as unknown as Fetch

// A relay device's requests go through the relay (relay.ts); a computer reached directly takes the plain fetch.
export const fetchFor =
  (d: Device) =>
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    isRelayDevice(d) ? relayCall(d, typeof input === "string" ? input : input instanceof URL ? input.href : input.url, init as Parameters<typeof relayCall>[2]) : http(input, init)

let current: Session | undefined

// A session that still has a minute left, or a new one signed by this phone's key (PairingError "signed_out" when the
// team removed this phone, "clock" when the phone's clock is off).
export async function session(d: Device): Promise<Session> {
  // A relay device has no bearer: its phone is proven by the sealed session (relay.ts), and the desktop's app ignores one.
  if (isRelayDevice(d)) return { token: "", expiresAt: Number.MAX_SAFE_INTEGER }
  if (current && current.expiresAt - Date.now() > 60_000) return current
  current = await openSession(d, httpCall, Base64Url.encode(getRandomBytes(18)))
  return current
}
export const dropSession = () => {
  current = undefined
}
// The bearer in use, to tell whether a request renewed it (link.tsx reconnects with the new one).
export const sessionToken = () => current?.token

// A one-use nonce for a signed request (random bytes, base64url).
export const newNonce = () => Base64Url.encode(getRandomBytes(18))

// Every request of a device goes through its signing fetch (signed.ts): with a confirmed action's Confirmation it signs
// what must be signed; without one (every other request) it never signs and doesn't send what must be.
const layerFor = (d: Device, c?: Confirmation) => FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(signingFetch(d, fetchFor(d), newNonce, c))))
const makeApi = (d: Device, token: string) => HttpApiClient.make(Api, { baseUrl: d.server, transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)) })
type ApiClient = Effect.Success<ReturnType<typeof makeApi>>

export { statusOf }

// One request with this phone's session. A 401 mid-session (an expired or revoked bearer) drops the session and signs
// a new one once; a removed phone then fails with PairingError "signed_out".
async function request<A>(d: Device, f: (api: ApiClient) => Effect.Effect<A, unknown>, c?: Confirmation): Promise<A> {
  const once = async () => {
    const s = await session(d)
    return makeApi(d, s.token).pipe(Effect.flatMap(f), Effect.provide(layerFor(d, c)), Effect.runPromise)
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

// The team's devices, read with this phone's session (devices.ts): the computers and the phones, this one included.
export async function listDevices(d: Device): Promise<ReadonlyArray<DeviceSummary>> {
  const s = await session(d)
  return readDevices(fetchFor(d), d.server, s.token)
}
export const listMessages = (d: Device, chatId: string): Promise<ReadonlyArray<Message>> => request(d, (api) => api.chats.messages({ params: { id: chatId } }))
// The day's brief (routines): what came in since the person last read it.
export const getToday = (d: Device): Promise<Today> => request(d, (api) => api.routines.today())
export const listRoutines = (d: Device): Promise<ReadonlyArray<Routine>> => request(d, (api) => api.routines.list())
// Runs a routine now: work, not a decision, so no lock; it starts in the routine's own chat.
export const runRoutine = (d: Device, id: string) => request(d, (api) => api.routines.run({ params: { id } }))
// Turns a routine on or off: a decision, so it runs signed with the confirmation the person gave on this phone.
export const setRoutineEnabled = (d: Device, id: string, enabled: boolean, c: Confirmation) =>
  request(d, (api) => api.routines.update({ params: { id }, payload: { enabled } }), c)
export const listMemories = (d: Device): Promise<ReadonlyArray<Memory>> => request(d, (api) => api.memories.list())
// Keep a proposed memory, or let one go (Discard, Undo): its state. A phone's session may be refused this (the
// card then says to decide on the computer).
export const setMemoryState = (d: Device, id: string, state: "active" | "forgotten"): Promise<Memory> =>
  request(d, (api) => api.memories.update({ params: { id }, payload: { state } }))

// A new chat with one agent on its own model (the box of Home and Recentes, or + › New chat in a project's chat): the
// same call the web's Home makes.
export const createChat = (d: Device, agent: Pick<Agent, "id" | "model">, projectId: string | null = null): Promise<Chat> =>
  request(d, (api) => api.chats.create({ payload: { projectId, agentIds: [agent.id], model: agent.model } }))
// + › Summarize the chat: older messages folded into its summary.
export const consolidateChat = (d: Device, chatId: string): Promise<Chat> => request(d, (api) => api.chats.consolidate({ params: { id: chatId } }))

// ---------- Work (M4): what a chat changed, its files, its Git ----------
// Reading is free; Undo and Git's commit, push, pull request and new branch are "decide": they take the Confirmation of
// the action that runs them (confirm.tsx), and without it the signing fetch refuses them.
export const listProjects = (d: Device): Promise<ReadonlyArray<Project>> => request(d, (api) => api.projects.list())
export const turnDiff = (d: Device, turnId: string): Promise<{ readonly files: ReadonlyArray<FileDiff>; readonly revertedAt: number | null }> =>
  request(d, (api) => api.chats.diff({ params: { id: turnId } }))
export const undoTurn = (d: Device, turnId: string, c: Confirmation) => request(d, (api) => api.chats.undo({ params: { id: turnId } }), c)
export const projectFiles = (d: Device, projectId: string, chatId: string): Promise<ReadonlyArray<WorkspaceFile>> =>
  request(d, (api) => api.projects.files({ params: { id: projectId }, query: { chatId } }))
export const readFile = (d: Device, chatId: string, path: string): Promise<{ readonly contents: string | null; readonly size: number }> =>
  request(d, (api) => api.chats.readFile({ params: { id: chatId }, query: { path } }))
export const gitStatus = (d: Device, chatId: string): Promise<GitStatus> => request(d, (api) => api.chats.git({ params: { id: chatId } }))
export const gitDraft = (d: Device, chatId: string, kind: "commit" | "pr") => request(d, (api) => api.chats.gitDraft({ params: { id: chatId }, payload: { kind } }))
export const gitCommit = (d: Device, chatId: string, message: string, c: Confirmation) =>
  request(d, (api) => api.chats.gitCommit({ params: { id: chatId }, payload: { message } }), c)
export const gitPush = (d: Device, chatId: string, c: Confirmation) => request(d, (api) => api.chats.gitPush({ params: { id: chatId } }), c)
export const gitPr = (d: Device, chatId: string, title: string, body: string, c: Confirmation) =>
  request(d, (api) => api.chats.gitPr({ params: { id: chatId }, payload: { title, body } }), c)
export const gitBranch = (d: Device, chatId: string, name: string, c: Confirmation) => request(d, (api) => api.chats.gitBranch({ params: { id: chatId }, payload: { name } }), c)
export const gitBranches = (d: Device, chatId: string): Promise<ReadonlyArray<GitBranch>> => request(d, (api) => api.chats.gitBranches({ params: { id: chatId } }))
export const gitCheckout = (d: Device, chatId: string, name: string, c: Confirmation) => request(d, (api) => api.chats.gitCheckout({ params: { id: chatId }, payload: { name } }), c)
export const gitCommitFiles = (d: Device, chatId: string, sha: string): Promise<ReadonlyArray<GitCommitFile>> => request(d, (api) => api.chats.gitCommitFiles({ params: { id: chatId, sha } }))
// The chat's shells (they outlive the screen); closing one is work.
export const listTerminals = (d: Device, chatId: string) => request(d, (api) => api.chats.terminals({ params: { id: chatId } }))
export const listRuns = (d: Device, chatId: string): Promise<ReadonlyArray<WorkStep>> => request(d, (api) => api.chats.runs({ params: { id: chatId } }))
// A picture in the chat's folder, for an image component: an image request can't use the client's fetch, so the
// bearer goes in the request's own headers.
export type PictureSource = { readonly uri: string; readonly headers: Readonly<Record<string, string>> }
export const pictureSource = async (d: Device, chatId: string, path: string): Promise<PictureSource> => {
  const url = `${d.server}/api/chats/${chatId}/file/raw?path=${encodeURIComponent(path)}`
  // A relay device's picture comes sealed through the relay, as a data URI (an image request can't be sealed).
  if (isRelayDevice(d)) return { uri: await relayPicture(d, url), headers: {} }
  return { uri: url, headers: { authorization: `Bearer ${(await session(d)).token}` } }
}
export const closeTerminal = (d: Device, chatId: string, terminal: string) => request(d, (api) => api.chats.closeTerminal({ params: { id: chatId, terminal } }))

// A file the person picked (a photo or a document), as the pickers describe it.
export type Picked = { readonly uri: string; readonly name: string; readonly mime: string; readonly size: number | undefined }
export class TooBig extends Error {}
const decodeAttachment = Schema.decodeUnknownSync(Attachment)

// Sends a picked file to the chat (POST /api/chats/:id/attachments takes the raw bytes, the name URI-encoded in
// x-file-name) and answers what the message then names by id. Over 20 MB it never leaves the phone.
export async function uploadAttachment(d: Device, chatId: string, file: Picked): Promise<Attachment> {
  if ((file.size ?? 0) > MAX_ATTACHMENT_BYTES) throw new TooBig(file.name)
  const body = await (await globalThis.fetch(file.uri)).blob()
  if (body.size > MAX_ATTACHMENT_BYTES) throw new TooBig(file.name)
  const once = async () => {
    const s = await session(d)
    return fetchFor(d)(`${d.server}/api/chats/${chatId}/attachments`, {
      method: "POST",
      headers: { authorization: `Bearer ${s.token}`, "content-type": file.mime || "application/octet-stream", [ATTACHMENT_NAME_HEADER]: encodeURIComponent(file.name) },
      body
    })
  }
  let res = await once()
  if (res.status === 401) {
    dropSession()
    res = await once()
  }
  if (!res.ok) throw new Error(`zorel: upload refused (${res.status})`)
  return decodeAttachment(await res.json())
}

// Talking to the team's Zorel, with the same contracts as the web app (packages/contracts): HTTP requests through
// HttpApiClient and live events through effect/rpc over one WebSocket at /rpc (live.ts). The phone signs in with its
// device session (a bearer token, one hour) instead of the browser's cookie; React Native's WebSocket can send that
// header on the handshake, which a browser's can't. The transport stays one Layer, so a relay can replace it later.
import { type Agenda, type Agent, Api, Attachment, type Chat, ChatPatch, type FileDiff, type GitStatus, MAX_ATTACHMENT_BYTES, type Memory, MemoryPatch, type Message, type NewTask, type Project, type Routine, type Suggestion, type SuggestionsSetting, type Task, type Today, type Trace, type Wait, type WorkspaceFile } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, TeamApi, type TeamView } from "@zorel/contracts/routes"
import { Effect, Layer, Schema } from "effect"
import { Base64, Base64Url } from "effect/encoding"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { getRandomBytes } from "expo-crypto"
import { type Device, type Fetch, openSession, PairingError, type Session, sameOriginFetch } from "./pairing"
import { isRelayDevice, relayFetch, relayHello, relayPicture } from "./relay"
import { type Confirmation, signingFetch, statusOf } from "./signed"

// Every request from the phone (FR-005: never redirected to another origin).
export const http = sameOriginFetch(globalThis.fetch.bind(globalThis))
export const httpCall = http as unknown as Fetch
// A device's own fetch: a relay device's requests go sealed through the relay (its address answers nothing else), any
// other device's go straight to its server.
export const fetchFor = (d: Device): typeof fetch => (isRelayDevice(d) ? relayFetch(d) : http)

let current: Session | undefined

// A session that still has a minute left, or a new one signed by this phone's key (PairingError "signed_out" when the
// team removed this phone, "clock" when the phone's clock is off). A relay device needs no bearer: the sealed session
// (opened with its key) is its sign-in, and the desktop runs its requests as its own; its session is a placeholder that
// renews (a new hello) every hour like a real one.
export async function session(d: Device): Promise<Session> {
  if (current && current.expiresAt - Date.now() > 60_000) return current
  if (isRelayDevice(d)) {
    await relayHello(d)
    current = { token: "relay", expiresAt: Date.now() + 3_600_000 }
  } else current = await openSession(d, httpCall, Base64Url.encode(getRandomBytes(18)))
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
const withBearer = (token: string) => ({ transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)) })
const makeApi = (d: Device, token: string) => HttpApiClient.make(Api, { baseUrl: d.server, ...withBearer(token) })
const makeTeamApi = (d: Device, token: string) => HttpApiClient.make(TeamApi, { baseUrl: d.server, ...withBearer(token) })
type ApiClient = Effect.Success<ReturnType<typeof makeApi>>
// What the contracts answer without exporting a type for it.
type TerminalSession = { readonly id: string; readonly n: number; readonly label: string | null; readonly ended: boolean; readonly busy: boolean }
type TurnDiff = { readonly turnId: string; readonly files: ReadonlyArray<FileDiff>; readonly revertedAt: number | null }

export { statusOf }

// The PairingError a relay call failed with (a removed phone), out of the HttpClientError that carries it.
const pairingErrorOf = (e: unknown): PairingError | undefined => {
  const cause = (e as { reason?: { cause?: unknown } } | null)?.reason?.cause
  return cause instanceof PairingError ? cause : undefined
}

// One effect with this phone's session. A 401 mid-session (an expired or revoked bearer) drops the session and signs
// a new one once; a removed phone then fails with PairingError "signed_out".
async function withSession<A>(d: Device, run: (token: string) => Effect.Effect<A, unknown, HttpClient.HttpClient>, c?: Confirmation): Promise<A> {
  const once = async () =>
    run((await session(d)).token).pipe(Effect.provide(layerFor(d, c)), Effect.runPromise).catch((e: unknown) => {
      throw pairingErrorOf(e) ?? e
    })
  try {
    return await once()
  } catch (e) {
    if (statusOf(e) !== 401) throw e
    dropSession()
    return once()
  }
}
const request = <A>(d: Device, f: (api: ApiClient) => Effect.Effect<A, unknown>, c?: Confirmation): Promise<A> =>
  withSession(d, (token) => makeApi(d, token).pipe(Effect.flatMap(f)), c)

export const listChats = (d: Device): Promise<ReadonlyArray<Chat>> => request(d, (api) => api.chats.list())
export const listAgents = (d: Device): Promise<ReadonlyArray<Agent>> => request(d, (api) => api.agents.list())
export const listMessages = (d: Device, chatId: string): Promise<ReadonlyArray<Message>> => request(d, (api) => api.chats.messages({ params: { id: chatId }, query: {} }))
// The day's brief (routines): what came in since the person last read it.
export const getToday = (d: Device): Promise<Today> => request(d, (api) => api.routines.today())
export const listRoutines = (d: Device): Promise<ReadonlyArray<Routine>> => request(d, (api) => api.routines.list())
// Runs a routine now: work, not a decision, so no lock; it starts in the routine's own chat.
export const runRoutine = (d: Device, id: string): Promise<void> => request(d, (api) => api.routines.run({ params: { id } }))
// Turns a routine on or off: a decision, so it runs signed with the confirmation the person gave on this phone.
export const setRoutineEnabled = (d: Device, id: string, enabled: boolean, c: Confirmation): Promise<Routine> =>
  request(d, (api) => api.routines.update({ params: { id }, payload: { enabled } }), c)
// Spec 031: the person's own agenda for a range (meetings from their calendar account, routines' next runs).
export const getAgenda = (d: Device, from: number, to: number): Promise<Agenda> => request(d, (api) => api.agenda.list({ query: { from, to } }))
export const getMemoryMap = (d: Device) => request(d, (api) => api.memories.map({ query: {} }))
export const listPages = (d: Device) => request(d, (api) => api.pages.list())
export const setPagePinned = (d: Device, id: string, pinned: boolean) => request(d, (api) => api.pages.update({ params: { id }, payload: { pinned } }))
export const listMemories = (d: Device): Promise<ReadonlyArray<Memory>> => request(d, (api) => api.memories.list())
// Keep a proposed memory, or let one go (Discard, Undo): its state. A phone's session may be refused this (the
// card then says to decide on the computer).
export const setMemoryState = (d: Device, id: string, state: "active" | "forgotten"): Promise<Memory> =>
  updateMemory(d, id, { state })
export const updateMemory = (d: Device, id: string, payload: typeof MemoryPatch.Type): Promise<Memory> =>
  request(d, (api) => api.memories.update({ params: { id }, payload }))

// Tasks (spec 027): the open ones, or the closed ones newest first. Concluding one (Sua vez) is work, not a decision.
export const listOpenTasks = (d: Device): Promise<ReadonlyArray<Task>> => request(d, (api) => api.tasks.list({ query: { open: "1" } }))
export const listClosedTasks = (d: Device): Promise<ReadonlyArray<Task>> => request(d, (api) => api.tasks.list({ query: { open: "0", limit: 50 } }))
// The commands agents left running (spec 063).
export const listRunningWaits = (d: Device): Promise<ReadonlyArray<Wait>> => request(d, (api) => api.tasks.runningWaits())
export const concludeTask = (d: Device, id: string): Promise<Task> => request(d, (api) => api.tasks.update({ params: { id }, payload: { closed: "done" } }))

// A task made by hand: started (its own chat opens) or planned; Iniciar starts a planned one.
export const createTask = (d: Device, body: NewTask): Promise<Task> => request(d, (api) => api.tasks.create({ payload: body }))
export const startTask = (d: Device, id: string): Promise<Task> => request(d, (api) => api.tasks.start({ params: { id } }))

// Suggestions from the person's own accounts (spec 030 D11): Iniciar makes a task in a new private channel.
export const listSuggestions = (d: Device): Promise<ReadonlyArray<Suggestion>> => request(d, (api) => api.suggestions.list())
export const startSuggestion = (d: Device, id: string, agentId: string): Promise<{ readonly chatId: string; readonly taskId: string }> =>
  request(d, (api) => api.suggestions.start({ params: { id }, payload: { agentId } }))
// The person's choice about suggestions from their own accounts (null: never answered).
export const setSuggestionsSetting = (d: Device, enabled: boolean): Promise<typeof SuggestionsSetting.Type> =>
  request(d, (api) => api.suggestions.setSetting({ payload: { enabled } }))
export const hideSuggestion = (d: Device, id: string): Promise<void> => request(d, (api) => api.suggestions.hide({ params: { id } }))

// The team (GET /api/team, TeamApi): who I am and the people's names. A local server has no team (it answers 404 or
// its web page), so any failure but a removed phone means "no team" (undefined), logged.
export const getTeam = (d: Device): Promise<TeamView | undefined> =>
  withSession(d, (token) => makeTeamApi(d, token).pipe(Effect.flatMap((api) => api.team.get()))).catch((e: unknown) => {
    if (e instanceof PairingError) throw e
    if (statusOf(e) !== 404) console.warn("zorel: reading the team failed", e)
    return undefined
  })

// A new chat with one agent on its own model (the box of Home and Recentes, or + › New chat in a project's chat): the
// same call the web's Home makes. `people`: the team's people it is shared with (none: private).
// `agentIds` replaces the lead as the chat's agents (a channel may start with none); the lead still gives the model.
export type NewChatOptions = { readonly agent: Pick<Agent, "id" | "model">; readonly agentIds?: ReadonlyArray<string>; readonly projectId?: string | null; readonly people?: ReadonlyArray<string> | undefined }
export const createChat = (d: Device, { agent, agentIds = [agent.id], projectId = null, people }: NewChatOptions): Promise<Chat> =>
  request(d, (api) => api.chats.create({ payload: { projectId, agentIds, model: agent.model, ...(people && people.length > 0 ? { people } : {}) } }))
export const listModels = (d: Device) => request(d, (api) => api.settings.models())
export const listAccounts = (d: Device) => request(d, (api) => api.accounts.list())
export const listUsage = (d: Device) => request(d, (api) => api.settings.usage({ query: { offset: -new Date().getTimezoneOffset() } }))
// `c` only when the account changes: that is "global", so it goes signed (capabilities.ts).
export const setChatModel = (d: Device, chatId: string, payload: Pick<typeof ChatPatch.Type, "model" | "modelPinned" | "accountId" | "effort">, c?: Confirmation) =>
  request(d, (api) => api.chats.update({ params: { id: chatId }, payload }), c)
// The chat won't go on by itself when the limit ends.
export const cancelResume = (d: Device, chatId: string) => request(d, (api) => api.chats.update({ params: { id: chatId }, payload: { resumeAt: null } }))
// An agent's own copy of the project: joined to it, or thrown away with its branch. Both are "decide".
export const mergeAgentCopy = (d: Device, id: string, agentId: string, c: Confirmation) => request(d, (api) => api.chats.mergeAgentWorktree({ params: { id, agentId } }), c)
export const discardAgentCopy = (d: Device, id: string, agentId: string, c: Confirmation) => request(d, (api) => api.chats.discardAgentWorktree({ params: { id, agentId } }), c)
export const renameChat = (d: Device, chatId: string, title: string): Promise<Chat> => request(d, (api) => api.chats.update({ params: { id: chatId }, payload: { title } }))
// + › Summarize the chat: older messages folded into its summary.
export const consolidateChat = (d: Device, chatId: string): Promise<Chat> => request(d, (api) => api.chats.consolidate({ params: { id: chatId } }))

// ---------- Work (M4): what a chat changed, its files, its Git ----------
// Reading is free; Undo and Git's commit, push, pull request and new branch are "decide": they take the Confirmation of
// the action that runs them (confirm.tsx), and without it the signing fetch refuses them.
export const listProjects = (d: Device): Promise<ReadonlyArray<Project>> => request(d, (api) => api.projects.list())
export const turnDiff = (d: Device, turnId: string): Promise<{ readonly files: ReadonlyArray<FileDiff>; readonly revertedAt: number | null }> =>
  request(d, (api) => api.chats.diff({ params: { id: turnId } }))
export const turnTrace = (d: Device, turnId: string): Promise<Trace> => request(d, (api) => api.chats.trace({ params: { id: turnId } }))
export const undoTurn = (d: Device, turnId: string, c: Confirmation): Promise<TurnDiff> => request(d, (api) => api.chats.undo({ params: { id: turnId } }), c)
export const projectFiles = (d: Device, projectId: string, chatId: string): Promise<ReadonlyArray<WorkspaceFile>> =>
  request(d, (api) => api.projects.files({ params: { id: projectId }, query: { chatId } }))
export const readFile = (d: Device, chatId: string, path: string): Promise<{ readonly contents: string | null; readonly size: number }> =>
  request(d, (api) => api.chats.readFile({ params: { id: chatId }, query: { path } }))
export const gitStatus = (d: Device, chatId: string): Promise<GitStatus> => request(d, (api) => api.chats.git({ params: { id: chatId } }))
export const gitDraft = (d: Device, chatId: string, kind: "commit" | "pr"): Promise<{ readonly title: string; readonly body: string }> => request(d, (api) => api.chats.gitDraft({ params: { id: chatId }, payload: { kind } }))
export const gitCommit = (d: Device, chatId: string, message: string, c: Confirmation): Promise<{ readonly sha: string }> =>
  request(d, (api) => api.chats.gitCommit({ params: { id: chatId }, payload: { message } }), c)
export const gitPush = (d: Device, chatId: string, c: Confirmation): Promise<void> => request(d, (api) => api.chats.gitPush({ params: { id: chatId } }), c)
export const gitPr = (d: Device, chatId: string, title: string, body: string, c: Confirmation): Promise<{ readonly url: string }> =>
  request(d, (api) => api.chats.gitPr({ params: { id: chatId }, payload: { title, body } }), c)
export const gitBranch = (d: Device, chatId: string, name: string, c: Confirmation): Promise<void> => request(d, (api) => api.chats.gitBranch({ params: { id: chatId }, payload: { name } }), c)
// The chat's shells (they outlive the screen); closing one is work.
export const listTerminals = (d: Device, chatId: string): Promise<ReadonlyArray<TerminalSession>> => request(d, (api) => api.chats.terminals({ params: { id: chatId } }))
export const closeTerminal = (d: Device, chatId: string, terminal: string): Promise<void> => request(d, (api) => api.chats.closeTerminal({ params: { id: chatId, terminal } }))

// One raw request (not through the contracts' client) with this phone's bearer; a 401 mid-session signs a new one once.
export async function authedFetch(d: Device, url: string, init: Omit<RequestInit, "headers"> & { readonly headers?: Record<string, string> } = {}): Promise<Response> {
  const once = async () => fetchFor(d)(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${(await session(d)).token}` } })
  const res = await once()
  if (res.status !== 401) return res
  dropSession()
  return once()
}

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
  const res = await authedFetch(d, `${d.server}/api/chats/${chatId}/attachments`, {
    method: "POST",
    headers: { "content-type": file.mime || "application/octet-stream", [ATTACHMENT_NAME_HEADER]: encodeURIComponent(file.name) },
    body
  })
  if (!res.ok) throw new Error(`zorel: upload refused (${res.status})`)
  return decodeAttachment(await res.json())
}

// A chat's attachment as a data URI an image shows (GET /api/attachments/:id, a read). A relay device's bytes go sealed
// through the relay; any other device's go straight to its server with the bearer, as the upload does.
export async function attachmentPicture(d: Device, id: string): Promise<string> {
  const url = `${d.server}/api/attachments/${id}`
  if (isRelayDevice(d)) return relayPicture(d, url)
  const res = await authedFetch(d, url)
  if (!res.ok) throw new Error(`zorel: picture refused (${res.status})`)
  const type = res.headers.get("content-type") ?? "application/octet-stream"
  return `data:${type};base64,${Base64.encode(new Uint8Array(await res.arrayBuffer()))}`
}

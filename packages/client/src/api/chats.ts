// The engine's chat endpoints (spec 036 phase 2): one chat's event stream, what its screen reads around it (agents,
// models, accounts, memories, context, trace) and what it does (send, steer, interrupt, retry, decide, rewind, undo).
// The pure folds the screen needs (the chat state reducer, the reply layout, the steps summary) are the contract's own;
// they are handed out here so a component never imports the contract.
import { Agent, Chat, CONTINUE_PREFIX, ContextUsage, Memory, Message, ModelInfo, ProviderAccount, Trace } from "@zorel/contracts"
import type { ChatPatch } from "@zorel/contracts"
import { emptyChat, reduceChat, workingAgents } from "@zorel/contracts/chat-state"
import { ChatEvent } from "@zorel/contracts/events"
import { interleave, summarize } from "@zorel/contracts/steps"
import { Schema } from "effect"
import { EngineError, ownZone, type Client } from "../client"

/** What changes on a chat (any of the fields; the engine validates each). */
type ChatChanges = typeof ChatPatch.Type
/** The overrides a person sets on a proposed agent before approving it. */
type AgentOverrides = ReadonlyArray<Record<string, unknown>>

const Sent = Schema.Struct({ turnId: Schema.String })
const Steered = Schema.Struct({ joined: Schema.Boolean })
const Rewound = Schema.Struct({ text: Schema.String })

/** The files an engine refusal names (`{"files": [...]}` in an undo conflict's body), when it names any. */
export function conflictFiles(error: unknown): string[] | undefined {
  const body = error instanceof EngineError ? error.body : undefined
  const files = body && typeof body === "object" ? (body as { files?: unknown }).files : undefined
  return Array.isArray(files) && files.length > 0 ? files.filter((file): file is string => typeof file === "string") : undefined
}

/** The `_tag` of an engine refusal's body. */
export function tagOf(error: unknown): unknown {
  const body = error instanceof EngineError ? error.body : undefined
  return body && typeof body === "object" ? (body as { _tag?: unknown })._tag : undefined
}

/** Whether the engine refused because only an owner or admin gives an agent full access. */
export const isAdminsOnly = (error: unknown): boolean => tagOf(error) === "AdminsOnly" || (error instanceof EngineError && error.message.includes("AdminsOnly"))

/** Whether a decision failed because its request was already decided or had expired (the engine's `ApprovalNotFound`). */
export function isApprovalGone(error: unknown): boolean {
  if (!(error instanceof EngineError)) return false
  return tagOf(error) ==="ApprovalNotFound" || error.message.includes("ApprovalNotFound")
}

/** `GET` route of one attachment's file. */
export const attachmentPath = (id: string) => `/api/attachments/${encodeURIComponent(id)}`

/** A client id for `send` (the engine drops a repeat of it). */
const clientId = () => `web-${globalThis.crypto.randomUUID()}`

export const chatsApi = (client: Client) => ({
  // ---- what the screen reads ----
  list: () => client.get("/api/chats", Schema.Array(Chat)),
  agents: () => client.get("/api/agents", Schema.Array(Agent)),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  memories: () => client.get("/api/memories", Schema.Array(Memory)),
  /** The `limit` messages before the time `before`, oldest first (a chat's page of older history). */
  older: (chatId: string, before: number, limit = 100) => client.get(`/api/chats/${chatId}/messages?before=${before}&limit=${limit}`, Schema.Array(Message)),
  context: (chatId: string) => client.get(`/api/chats/${chatId}/context`, ContextUsage),
  trace: (turnId: string) => client.get(`/api/turns/${turnId}/trace`, Trace),

  /** The chat's events: a snapshot first, then live ones. Returns the stop function; a reconnect subscribes again. */
  subscribe: (chatId: string, onEvent: (event: typeof ChatEvent.Type) => void, onError?: (error: EngineError) => void) =>
    client.stream("subscribeChat", { chatId }, ChatEvent, onEvent, onError),

  // ---- what the screen does ----
  /** Sends a message (the agents it names must be in the chat already: `patch` their ids first). `goesOn`: it continues the request before it. */
  send: (chatId: string, input: { text: string; attachmentIds?: string[]; goesOn?: boolean }) =>
    client.rpc("send", { chatId, clientId: `${input.goesOn ? CONTINUE_PREFIX : ""}${clientId()}`, text: input.text, timeZone: ownZone(), ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}) }, Sent),
  /** Into the reply in progress when its engine takes it (`joined`), else that reply stops and this is a turn of its own. */
  steer: (chatId: string, input: { text: string; attachmentIds?: string[] }) =>
    client.rpc("steer", { chatId, text: input.text, ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}) }, Steered),
  /** One reply (`turnId`) or everything in the chat. */
  interrupt: (chatId: string, turnId?: string) => client.rpc("interrupt", { chatId, ...(turnId ? { turnId } : {}) }, Schema.Unknown),
  retry: (chatId: string, messageId: string) => client.rpc("retry", { chatId, messageId }, Schema.Unknown),
  decide: (approvalId: string, outcome: "approved" | "always" | "denied", options: { reason?: string; overrides?: AgentOverrides; actionHash?: string } = {}) =>
    client.rpc("decide", { approvalId, outcome, ...options }, Schema.Unknown),
  patch: (chatId: string, changes: ChatChanges) => client.patch(`/api/chats/${chatId}`, changes, Chat),
  /** Back to a message: it and what follows leave the chat; the text returns for the box. A refusal may name files. */
  rewind: (chatId: string, messageId: string, files: boolean) => client.post(`/api/chats/${chatId}/rewind`, { messageId, files }, Rewound),
  undoTurn: (turnId: string) => client.post(`/api/turns/${turnId}/undo`, {}, Schema.Unknown),
  /** Folds the older messages into the chat's summary. */
  compact: (chatId: string) => client.post(`/api/chats/${chatId}/consolidate`, {}, Chat),
  /** Undo of what an agent kept on its own from a chat. */
  forgetMemory: (id: string) => client.patch(`/api/memories/${id}`, { state: "forgotten" }, Memory),

  /** Gives a memory another owner (`user`, `project:<id>` or `agent:<id>`), as the chat's memory line offers. */
  moveMemory: (id: string, scope: string) => client.patch(`/api/memories/${encodeURIComponent(id)}`, { scope }, Memory),
  /** The route an attachment's bytes come from (GET, behind the engine's secret: only the shell may fetch it). */
  attachmentPath,

  // ---- pure rules of the contract, for the components ----
  conflictFiles,
  isApprovalGone,
  isAdminsOnly,
  logic: { emptyChat, reduceChat, workingAgents, interleave, summarize }
})

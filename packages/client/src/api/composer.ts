// The engine's composer endpoints (spec 036 phase 2): what the message box sends, steers and stops, the models and
// accounts its picker lists, the chat's slash commands, and the chat patches it makes (who joins, the model).
// A file's bytes do not travel here: the page uploads them through the shell (apps/web `upload.ts`), and
// `attachment` decodes the answer.
import type { SelectionContext } from "@zorel/contracts/artifacts"
import { Attachment, Chat, EngineCommand, ModelInfo, ProviderAccount } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client.ts"

const Sent = Schema.Struct({ turnId: Schema.String })
const Steered = Schema.Struct({ joined: Schema.Boolean })

interface SendInput {
  chatId: string
  /** Idempotency key (8 to 64 characters): the same id sent twice is one message. */
  clientId: string
  text: string
  attachmentIds?: readonly string[]
  /** The artifact open beside the chat and its selection (the Conversa panel). */
  artifact?: SelectionContext
}

/** What a picker may change on a chat: absent keys stay as they are. */
interface ChatModelPatch {
  model?: string
  modelPinned?: boolean
  accountId?: string | null
  effort?: "low" | "medium" | "high" | "max" | null
  access?: "workspace" | "ask" | "full" | null
  agentIds?: readonly string[]
}

export const composerApi = (client: Client) => ({
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  /** The slash commands the chat's engine offers (Claude Code's built-in and custom ones). */
  commands: (chatId: string) => client.get(`/api/chats/${encodeURIComponent(chatId)}/commands`, Schema.Array(EngineCommand)),
  send: ({ chatId, clientId, text, attachmentIds, artifact }: SendInput) =>
    client.rpc("send", { chatId, clientId, text, ...(attachmentIds?.length ? { attachmentIds } : {}), ...(artifact ? { artifact } : {}) }, Sent),
  /** "Send now": joins the reply in progress (`joined`), else that reply stops and this is a turn of its own. */
  steer: (chatId: string, text: string, attachmentIds: readonly string[] = []) =>
    client.rpc("steer", { chatId, text, ...(attachmentIds.length ? { attachmentIds } : {}) }, Steered),
  /** Stops one reply (`turnId`) or every reply of the chat. The queue stays: it goes on once the chat is free. */
  interrupt: (chatId: string, turnId?: string) => client.rpc("interrupt", { chatId, ...(turnId ? { turnId } : {}) }, Schema.Unknown).then(() => undefined),
  patchChat: (chatId: string, patch: ChatModelPatch) => client.patch(`/api/chats/${encodeURIComponent(chatId)}`, patch, Chat),
  /** The /compact command: folds the older messages into the chat's summary. */
  consolidate: (chatId: string) => client.post(`/api/chats/${encodeURIComponent(chatId)}/consolidate`, {}, Chat),
  /** Decodes the engine's answer to an upload (`POST /api/chats/:id/attachments`, made by the shell). */
  attachment: (raw: unknown) => Schema.decodeUnknownSync(Attachment as never)(raw) as typeof Attachment.Type
})

// What every row of the timeline reads: the chat's state, the lists around it (agents, models…), what is open or copied,
// and the intents a control raises (retry, stop, open the trace…). One context, so a row takes no long prop list.
import { createContext, useContext } from "react"
import type { Names } from "./model/rules"
import type { Person } from "./people"
import type { ProjectRow } from "./panels/types"
import type { Agent, Chat, ChatState, Memory, ModelInfo, ProviderAccount } from "./types"

export type SendState = "sending" | "failed"

export interface ChatActions {
  retry: (messageId: string) => void
  /** Use another model: this chat's model becomes `model`, then the turn runs again. */
  retryWith: (model: string, messageId: string) => void
  /** Stops a reply (the one `turnId` names), else the chat's replies. */
  stop: (turnId?: string) => void
  askRewind: (messageId: string, at: number) => void
  askUndo: (turnId: string) => void
  openTrace: (turnId: string) => void
  openTask: (chatId: string) => void
  openAgent: (agentId: string) => void
  /** The turn's changes in the side panel (the Changes tab). */
  viewChanges: (turnId: string) => void
  /** An agent's browser in the side panel, to take over. */
  openBrowser: (owner: string) => void
  forgetMemory: (id: string) => void
  /** Continue on a stop card: the words go at once, not queued. */
  continueChain: (note: number, text: string) => void
  /** Opens the Inbox (a decision waits there). */
  openPending: () => void
  /** Writes a message at once (a suggestion of the Builder's intro). */
  say: (text: string) => void
  /** The Builder's proposal: Create (approved, with what "Edit first" changed: one override per agent) or Discard (denied). */
  decideProposal: (approve: boolean, overrides?: ReadonlyArray<Record<string, unknown>>) => void
  /** Moves a memory the chat's line shows to another owner (`user`, `project:<id>`, `agent:<id>`). */
  moveMemory: (id: string, scope: string) => void
  toggle: (key: string) => void
  copy: (id: string, text: string) => void
}

export interface ChatCtxValue {
  chatId: string
  chat: ChatState
  record: Chat | undefined
  agents: ReadonlyArray<Agent>
  chats: ReadonlyArray<Chat>
  models: ReadonlyArray<ModelInfo>
  accounts: ReadonlyArray<ProviderAccount>
  memories: ReadonlyArray<Memory>
  names: Names
  /** A team server: who I am and its people (undefined and empty on this computer). */
  me: string | undefined
  people: ReadonlyArray<Person>
  projects: ReadonlyArray<ProjectRow>
  /** Whether a turn is queued or running. */
  busy: boolean
  /** Whether this is a conversation with Zorel that creates agents. */
  builder: boolean
  /** The Builder's decision is on its way ("Creating…" lasts until its turn ends). */
  builderBusy: boolean
  open: ReadonlySet<string>
  copied: string | undefined
  /** The message a link opened the chat at, marked for a moment. */
  marked: string | undefined
  sending: Readonly<Record<number, SendState>>
  undoErrors: Readonly<Record<string, string>>
  /** Whether the person's own client may undo and rewind. */
  actions: ChatActions
}

const Ctx = createContext<ChatCtxValue | undefined>(undefined)
export const ChatProvider = Ctx.Provider

export function useChatCtx(): ChatCtxValue {
  const value = useContext(Ctx)
  if (!value) throw new Error("useChatCtx outside a chat")
  return value
}

/** An agent's position among all agents (its hue when it chose none). */
export const toneOf = (agents: ReadonlyArray<Agent>, id: string | null | undefined): { color: string | null | undefined; position: number } => {
  const at = agents.findIndex((agent) => agent.id === id)
  return { color: at >= 0 ? agents[at]?.color : undefined, position: Math.max(0, at) }
}

// What every row of the timeline reads: the chat's state, the lists around it (agents, models…), what is open or copied,
// and the intents a control raises (retry, stop, open the trace…). One context, so a row takes no long prop list.
import { t } from "@zorel/i18n"
import { createContext, useContext } from "react"
import type { QuestionDraft } from "../inbox/approval-card"
import type { ModelChoice } from "./model-picker/rules"
import type { Names } from "./model/rules"
import type { Work } from "./model/works"
import type { Person } from "./people"
import type { ProjectRow } from "./panels/types"
import type { Agent, Chat, ChatState, Memory, Message, ModelInfo, ProviderAccount, Wait } from "./types"

/** What the person answers to a request. */
export type Outcome = "approved" | "always" | "denied"
export type SendState = "sending" | "failed"

export interface ChatActions {
  retry: (messageId: string) => void
  /** Use another model: this chat's model becomes `model`, then the turn runs again. */
  retryWith: (choice: ModelChoice, messageId: string) => void
  /** Stops a reply (the one `turnId` names), else the chat's replies. */
  stop: (turnId?: string) => void
  askRewind: (messageId: string, at: number) => void
  askUndo: (turnId: string) => void
  openTrace: (turnId: string) => void
  openTask: (chatId: string) => void
  /** A part of a request beside the chat, by its task's id (it may have no chat of its own). */
  openPart: (taskId: string) => void
  /** What a command an agent left running prints, beside the chat; pressed again, it closes. */
  openWait: (id: string) => void
  /** Stops a command an agent left running, with all it started (spec 063). */
  stopWait: (id: string) => void
  /** Opens the dialog that answers what a part of a request asks. */
  answer: (approvalId: string) => void
  openAgent: (agentId: string) => void
  /** The turn's changes in the side panel (the Changes tab). */
  viewChanges: (turnId: string) => void
  /** An agent's browser in the panel, to watch or, with `take`, in the person's control. */
  openBrowser: (owner: string, take: boolean) => void
  /** An artifact an agent made or changed, in a dialog over the chat. */
  openArtifact: (id: string) => void
  forgetMemory: (id: string) => void
  /** Continue on a stop card: the words go at once, not queued. */
  continueChain: (note: number, text: string) => void
  /** Sends the person's decision on a card (once per card: a second one for the same id is dropped). A question's answer rides as `reason`; a Connect card also opens Settings › Connectors, which its caller does. */
  decide: (approvalId: string, outcome: Outcome, reason?: string) => void
  /** Keeps what the person has picked or typed on a question card, so it outlives the row that unmounts when the list scrolls away. */
  draft: (approvalId: string, draft: QuestionDraft) => void
  /** An agent's proposal of new agents: Create (approved, with what "Edit first" changed: one override per agent) or Discard (denied). */
  decideProposal: (approve: boolean, overrides?: ReadonlyArray<Record<string, unknown>>) => void
  /** Moves a memory the chat's line shows to another owner (`user`, `project:<id>`, `agent:<id>`). */
  moveMemory: (id: string, scope: string) => void
  toggle: (key: string) => void
  copy: (id: string, text: string) => void
  /** The message box answers this message: its first words go quoted with what is sent. */
  reply: (message: Message) => void
  /** Scrolls to a message and marks it for a moment. */
  showMessage: (id: string) => void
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
  /** The requests of this chat with a card (spec 062). */
  works: ReadonlyArray<Work>
  /** What agents left running here, the ended ones too (spec 063), and the ones being stopped. */
  waits: ReadonlyArray<Wait>
  stopping: ReadonlySet<string>
  /** The one open beside the chat. */
  waitOpen: string | undefined
  names: Names
  /** A team server: who I am and its people (undefined and empty on this computer). */
  me: string | undefined
  people: ReadonlyArray<Person>
  projects: ReadonlyArray<ProjectRow>
  /** Whether a turn is queued or running. */
  busy: boolean
  /** The artifact this chat sits beside (its own panel): already on screen, so its replies draw no card of it. */
  beside: string | undefined
  /** The decision on the open agent proposal is on its way. */
  deciding: boolean
  open: ReadonlySet<string>
  copied: string | undefined
  /** The message a link opened the chat at, marked for a moment. */
  marked: string | undefined
  sending: Readonly<Record<number, SendState>>
  undoErrors: Readonly<Record<string, string>>
  /** The answers being written on question cards, by approval id. */
  drafts: Readonly<Record<string, QuestionDraft>>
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
export const toneOf = (agents: ReadonlyArray<Agent>, id: string | null | undefined): { name: string; color: string | null | undefined; position: number } => {
  const at = agents.findIndex((agent) => agent.id === id)
  return { name: agents[at]?.name ?? t("app.name"), color: at >= 0 ? agents[at]?.color : undefined, position: Math.max(0, at) }
}

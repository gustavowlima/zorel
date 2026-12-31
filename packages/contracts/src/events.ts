// Turn contract: what the engine emits and what the UI draws (ARCHITECTURE §4 and §5).
// The screen prototype is the spec: timed steps, pending/decided approval,
// handoff between agents, model switch, learning, receipt and status of each chat.
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Access, AdminsOnly, AgentPermissions, AgentWorktree, Effort, Id, MAX_ATTACHMENTS, Message, Millis, ModelId, Switch, WorkStep } from "./index"
import { SelectionContext } from "./artifacts"
import { Name } from "./entities"
import { Text } from "./flow"
import { AgentDescription, AgentTitle, ProposedAgent } from "./inputs"

export { WorkStep }

// ---------- turn ----------

// Server errors as codes: the UI translates (i18n, UI phase). Engine errors stay free text.
export const ErrorCode = {
  interrupted: "interrupted", // you stopped
  cancelled: "cancelled", // was queued when you stopped
  serverRestarted: "server_restarted", // the server went down midway; the partial was saved
  chatRemoved: "chat_removed",
  replyLimit: "reply_limit", // the reply passed its agent's token limit: it stopped (Continue goes on)
  budgetLimit: "budget_limit" // the agent's token budget for its period has no room for this turn's estimate: it didn't start
} as const
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]

const TurnState = Schema.Literals(["queued", "running", "completed", "failed", "interrupted"])

export const Usage = Schema.Struct({
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedTokens: Schema.Number
}).annotate({ identifier: "Usage" })
export type Usage = typeof Usage.Type

export const Turn = Schema.Struct({
  id: Id,
  chatId: Id,
  agentId: Schema.NullOr(Id),
  model: Schema.String,
  accountId: Schema.NullOr(Id), // provider account used (multi-account, D14)
  clientId: Schema.NullOr(Id), // `send` idempotency; chained turns have none
  state: TurnState,
  startedAt: Schema.NullOr(Millis),
  endedAt: Schema.NullOr(Millis),
  firstTokenAt: Schema.NullOr(Millis), // latency to first text
  error: Schema.NullOr(Schema.String), // ErrorCode or the engine message
  usage: Usage
}).annotate({ identifier: "Turn" })
export type Turn = typeof Turn.Type

// ---------- approvals (ARCHITECTURE §9.2) ----------

// The tool an agent asks the person a question with (a "question" approval). Its steps use exactly this name: servers and clients compare for equality.
export const ASK_TOOL_NAME = "zorel_ask_user"
const ApprovalKind = Schema.Literals(["command", "edit", "tool", "network", "question"]) // question: zorel_ask_user (summary: the question; args: {"options": [...]})
// One agent in a proposal to create agents: inputs.ts (the card and the New agent form share it).
export { ProposedAgent }
// What a proposal card is about, as data, so each screen words it in the person's language.
export const ProposalOf = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("create"), agents: Schema.Array(ProposedAgent) }),
  Schema.Struct({ kind: Schema.Literal("update"), name: Schema.String })
]).annotate({ identifier: "ProposalOf" })
export type ProposalOf = typeof ProposalOf.Type

// Words a screen shows in the person's language: a key of packages/i18n's catalog and the values for its
// placeholders. The server picks them from what it knows about a call (its kind, the tool, the connector or host it
// goes to), never from text the agent wrote, so an agent can't word its own request to look harmless.
export const Phrase = Schema.Struct({
  key: Schema.String.check(Schema.isMaxLength(120)),
  params: Schema.optional(Schema.Record(Schema.String, Schema.String.check(Schema.isMaxLength(200))))
}).annotate({ identifier: "Phrase" })
export type Phrase = typeof Phrase.Type

// Spec 053: what the asking agent's reviewer said, as the server read it (never the agent's own words about it).
export const ReviewVerdict = Schema.Literals(["approved", "changes_requested", "blocked"])
export const ApprovalReview = Schema.Struct({
  by: Id, // the reviewer agent
  verdict: Schema.NullOr(ReviewVerdict), // null: the reviewer gave no readable verdict (not approved)
  round: Schema.Number,
  at: Millis
}).annotate({ identifier: "ApprovalReview" })
export type ApprovalReview = typeof ApprovalReview.Type

export const Approval = Schema.Struct({
  id: Id,
  chatId: Id,
  turnId: Schema.NullOr(Id), // null: a routine flow's step asks (runStepId), not a turn
  personId: Schema.optionalKey(Schema.NullOr(Id)), // spec 030: who started the turn, the one who decides in a shared channel; null: a routine (the channel's owners)
  runStepId: Schema.optional(Schema.NullOr(Id)),
  stepId: Schema.NullOr(Id),
  agentId: Schema.NullOr(Id),
  kind: ApprovalKind,
  tool: Schema.String,
  summary: Schema.String, // "Run bun test apps/server in the project folder"
  args: Schema.String, // JSON with masked secrets
  cwd: Schema.NullOr(Schema.String),
  alwaysKey: Schema.NullOr(Schema.String), // set when "Always allow" applies: the rule it saves on the agent
  proposal: Schema.optional(Schema.NullOr(ProposalOf)), // a proposal to create or change agents
  createdAt: Millis,
  expiresAt: Millis,
  // Plain words for the Pendências (spec 021 M3). Absent on cards made before them: show `summary`.
  title: Schema.optional(Phrase), // what the agent wants to do, after "{agent} wants to": "use Instagram: publish post"
  consequence: Schema.optional(Phrase), // what happens if the person approves, after "If you approve:"
  actionLabel: Schema.optional(Phrase), // the approve button's verb ("Publish"); absent: the screen's "Approve"
  actionHash: Schema.optional(Schema.NullOr(Schema.String)), // spec 047: SHA-256 of the action this card approves; send it back with the decision (a stale card is refused)
  preview: Schema.optional(Schema.String), // exactly what will be done or sent, secrets masked (≤ 2000 characters)
  review: Schema.optional(ApprovalReview), // spec 053: the latest review of this agent's work in the chat, when the card was drawn
  // Only in `expiredApprovals`: the request ended unanswered at `decidedAt` and nothing was done.
  outcome: Schema.optional(Schema.Literal("expired")),
  decidedAt: Schema.optional(Millis)
}).annotate({ identifier: "Approval" })
export type Approval = typeof Approval.Type

// What the person set on a proposed agent before approving it (on the card): any of what the creation form holds.
export const AgentOverride = Schema.Struct({
  name: Schema.optional(Name),
  title: Schema.optional(AgentTitle),
  description: Schema.optional(AgentDescription),
  instructions: Schema.optional(Text(8000)),
  model: Schema.optional(ModelId),
  accountId: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(200)))),
  effort: Schema.optional(Schema.NullOr(Effort)),
  access: Schema.optional(Access),
  permissions: Schema.optional(AgentPermissions)
}).annotate({ identifier: "AgentOverride" })
export type AgentOverride = typeof AgentOverride.Type

export const ApprovalOutcome = Schema.Literals(["approved", "always", "denied", "expired"])
export type ApprovalOutcome = typeof ApprovalOutcome.Type

// How a request in a chat ended: it stays in the reply that asked.
export const DecidedApproval = Schema.Struct({
  approval: Approval,
  outcome: ApprovalOutcome,
  reason: Schema.NullOr(Schema.String), // what the person said with it
  at: Millis,
  personId: Schema.NullOr(Id) // who decided; null: nobody did in time, or it isn't known
}).annotate({ identifier: "DecidedApproval" })
export type DecidedApproval = typeof DecidedApproval.Type

// ---------- status of each chat (sidebar) ----------

// An agent of this chat waiting on teammates: their answers to its @mention here (taskChatId null), or a task it
// gave with zorel_start_task (taskChatId: the task's chat).
export const AgentWait = Schema.Struct({ agentId: Id, on: Schema.Array(Id), taskChatId: Schema.NullOr(Id) }).annotate({ identifier: "AgentWait" })
export type AgentWait = typeof AgentWait.Type

export const ChatStatus = Schema.Struct({
  chatId: Id,
  state: Schema.Literals(["idle", "running", "waiting", "failed"]), // waiting: needs you
  agentId: Schema.NullOr(Id),
  label: Schema.String, // "Architect is writing migrations", "Coder waits for your OK"
  unread: Schema.Boolean,
  updatedAt: Millis,
  waits: Schema.optionalKey(Schema.Array(AgentWait)), // absent or empty: nobody waits on a teammate
  agentIds: Schema.optionalKey(Schema.Array(Id)) // two or more agents at work at once (spec 016); absent: one or none
}).annotate({ identifier: "ChatStatus" })
export type ChatStatus = typeof ChatStatus.Type

// ---------- chat events ----------

// Why a chain of hand-offs stopped (spec 035): a repeat of open or done work, rounds with no progress, an agent giving
// the same answer, two hours without you, the turn budget, or names past the mention cap.
export const ChainStop = Schema.Literals(["repeat", "stall", "same", "time", "budget", "mentions"])
export type ChainStop = typeof ChainStop.Type

const ChatSnapshot = Schema.Struct({
  messages: Schema.Array(Message), // since the summary: the latest ones, `hasOlder` when more come before
  hasOlder: Schema.optionalKey(Schema.Boolean),
  turns: Schema.Array(Turn), // in progress and queued
  partial: Schema.Array(Schema.Struct({ turnId: Id, text: Schema.String })), // text so far of the running ones, and of a queued one the pause cut
  steps: Schema.Array(WorkStep), // of the same turns
  approvals: Schema.Array(Approval), // open
  decided: Schema.optionalKey(Schema.Array(DecidedApproval)), // the latest ones answered here, oldest first
  status: ChatStatus
})

export const ChatEvent = Schema.TaggedUnion({
  snapshot: { snapshot: ChatSnapshot }, // always first; reconnect = subscribe again
  message: { message: Message }, // your new message (the agent's arrives in turn-completed)
  queued: { turn: Turn }, // of a turn already running: the pause cut it, it goes on at Resume
  "turn-started": { turn: Turn },
  text: { turnId: Id, delta: Schema.String }, // batched every 100 ms or 8 KiB
  reasoning: { turnId: Id, delta: Schema.String },
  "step-started": { step: WorkStep },
  "step-finished": { step: WorkStep },
  approval: { approval: Approval },
  "approval-resolved": { approvalId: Id, outcome: ApprovalOutcome, reason: Schema.NullOr(Schema.String), by: Schema.Literals(["user", "rule", "expiry"]) },
  // reply: back to the agent that handed the work over; limit: the chain stopped; route: picked by the router (reason).
  // via "limit": `stop` says why the chain stopped and `to` who it held back (Continue calls them again); "route":
  // `reason` is the router's words.
  handoff: { turnId: Id, from: Schema.NullOr(Id), to: Schema.Array(Id), via: Schema.Literals(["mention", "send_message", "start_task", "reply", "limit", "route"]), reason: Schema.optional(Schema.String), stop: Schema.optional(ChainStop) },
  failover: { turnId: Id, switch: Switch }, // the turn moves to the next alternative; its partial text is dropped
  resumed: { turnId: Id }, // the server restarted mid-turn, or the pause ended: the agent goes on from what was saved (spec 047)
  continuing: { turnId: Id }, // the connection dropped mid-reply: the same agent is asked to go on once; text and steps are kept
  // An agent in "auto" memory mode saved facts from this chat on its own: the chat says what, and Undo forgets one
  // (PATCH /api/memories/:id with state "forgotten"). Sent after the chat's consolidation, to anyone subscribed.
  remembered: { memories: Schema.Array(Schema.Struct({ id: Id, scope: Schema.String, text: Schema.String })) },
  "turn-completed": { turn: Turn, message: Schema.NullOr(Message) }, // null: a quiet routine run (no reply saved)
  "turn-failed": { turn: Turn, message: Schema.NullOr(Message) },
  interrupted: { turn: Turn, message: Schema.NullOr(Message) }, // partial text preserved
  status: { status: ChatStatus },
  // An agent moved to a worktree of its own in this chat (spec 016): another turn was editing its folder.
  worktree: { agentId: Id, worktree: AgentWorktree },
  // An agent's own worktree in this chat was dropped because its turn ended with nothing in it (spec 016): the folder is
  // the project's again for its next turn, and the card for it goes.
  "worktree-removed": { agentId: Id }
})
export type ChatEvent = typeof ChatEvent.Type

// ---------- RPC over WebSocket at /rpc ----------

export class ChatNotFound extends Schema.TaggedError<ChatNotFound>()("ChatNotFound", { chatId: Id }) {}
// Every reply comes from an agent: a chat whose agents are all gone (archived, deleted) asks who continues it first.
export class ChatNeedsAgent extends Schema.TaggedError<ChatNeedsAgent>()("ChatNeedsAgent", { chatId: Id }) {}
export class ApprovalNotFound extends Schema.TaggedError<ApprovalNotFound>()("ApprovalNotFound", { approvalId: Id }) {} // already decided or expired

const SendPayload = {
  chatId: Id,
  clientId: Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(64)),
  text: Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(100_000)),
  model: Schema.optional(ModelId),
  attachmentIds: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_ATTACHMENTS))), // uploaded first (POST /api/chats/:id/attachments)
  timeZone: Schema.optional(Schema.String.check(Schema.isMaxLength(64))), // the sender's own clock: "every day at 7" is 7 there
  artifact: Schema.optional(SelectionContext) // the artifact open beside the chat and what is selected in it (spec 044 plan 3.6), structured, not pasted text
}

// What a routine run tells the person (spec 012): the web app turns it into a desktop notification.
export const Notice = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literal("routine"),
  runId: Schema.String,
  routineId: Schema.String,
  chatId: Schema.String,
  title: Schema.String,
  text: Schema.String,
  outcome: Schema.Literals(["nothing", "something", "needs", "quiet"]) // quiet never reaches the hub: a quiet run is announced to no one
}).annotate({ identifier: "Notice" })
export type Notice = typeof Notice.Type

// A list someone changed (any person, any device): clients read that list again. Only its name travels; the list
// itself comes filtered by what the reader may see. An artifact change also names the artifact `id` and its `version` (never
// content): embeds of it resolve again, and that call does the access check.
export const ListChanged = Schema.Struct({ list: Schema.Literals(["projects", "chats", "agents", "teams", "routines", "memories", "tasks", "artifacts", "pause", "agenda", "whatsapp"]), id: Schema.optional(Schema.String), version: Schema.optional(Schema.Number) }).annotate({ identifier: "ListChanged" })
export type ListChanged = typeof ListChanged.Type

// A comment thread of an artifact changed (specs/044-artifacts/comments.md): no content, only where and how new. Clients of
// that artifact read the thread again; the read does the access check. Travels on the same `changes` stream.
export const ThreadsChanged = Schema.Struct({ list: Schema.Literal("threads"), artifact: Schema.String, thread: Schema.String, version: Schema.Number }).annotate({ identifier: "ThreadsChanged" })
export type ThreadsChanged = typeof ThreadsChanged.Type

export const ZorelRpc = RpcGroup.make(
  Rpc.make("send", { payload: SendPayload, success: Schema.Struct({ turnId: Id }), error: Schema.Union([ChatNotFound, ChatNeedsAgent]) }),
  Rpc.make("steer", {
    payload: { chatId: Id, text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000)), attachmentIds: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_ATTACHMENTS))) },
    // joined: the message went into the reply in progress; false: that reply was stopped and the message is a turn of its own.
    success: Schema.Struct({ joined: Schema.Boolean }),
    error: ChatNotFound
  }),
  // turnId: stop that one reply (several agents may be at work in the chat); absent: everything in the chat.
  Rpc.make("interrupt", { payload: { chatId: Id, turnId: Schema.optional(Id) } }),
  // A reply that failed, was stopped or hit its limit: the same agent (or the lead) answers again.
  Rpc.make("retry", { payload: { chatId: Id, messageId: Id }, error: ChatNotFound }),
  // overrides: on an agent proposal (zorel_create_agent), what the person set before approving, one per proposed agent
  // in the proposal's order; applied as the agents are created.
  Rpc.make("decide", { payload: { approvalId: Id, outcome: Schema.Literals(["approved", "always", "denied"]), reason: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))), overrides: Schema.optional(Schema.Array(AgentOverride).check(Schema.isMaxLength(8))), actionHash: Schema.optional(Schema.String) }, error: Schema.Union([ApprovalNotFound, AdminsOnly]) }),
  Rpc.make("subscribeChat", { payload: { chatId: Id }, success: ChatEvent, error: ChatNotFound, stream: true }),
  Rpc.make("subscribeStatus", { success: ChatStatus, stream: true }), // all chats: sidebar and "Needs you"
  Rpc.make("notices", { success: Notice, stream: true }), // what routines tell the person (spec 012): desktop notifications
  Rpc.make("changes", { success: Schema.Union([ListChanged, ThreadsChanged]), stream: true }), // lists (and comment threads) changed by anyone: read them again
  Rpc.make("approvals", { success: Schema.Array(Approval) }), // open approvals of every chat ("Needs you")
  Rpc.make("expiredApprovals", { success: Schema.Array(Approval) }) // the ones that ended unanswered in the last 24 h
)

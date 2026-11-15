// Turn contract: what the engine emits and what the UI draws (ARCHITECTURE §4 and §5).
// The screen prototype is the spec: timed steps, pending/decided approval,
// handoff between agents, model switch, learning, receipt and status of each chat.
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Access, AgentPermissions, AgentWorktree, Effort, FileChange, MAX_ATTACHMENTS, Message, ModelId, Switch } from "./index.ts"

export { FileChange }

const Id = Schema.String
const Millis = Schema.Number // epoch or duration in ms

// ---------- turn ----------

// Server errors as codes: the UI translates (i18n, UI phase). Engine errors stay free text.
export const ErrorCode = {
  interrupted: "interrupted", // you stopped
  cancelled: "cancelled", // was queued when you stopped
  serverRestarted: "server_restarted", // the server went down midway; the partial was saved
  chatRemoved: "chat_removed",
  replyLimit: "reply_limit", // the reply passed its agent's token limit: it stopped (Continue goes on)
  monthlyLimit: "monthly_limit" // the agent used its month's tokens: it didn't start
} as const
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]
// Old messages stored "interrompido" as text.
export const isInterruption = (error: string | null) =>
  !!error && (error === ErrorCode.interrupted || error === ErrorCode.cancelled || error === ErrorCode.serverRestarted || error.startsWith("interrompido"))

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

// ---------- steps (the activity pill and the expanded detail) ----------

const StepKind = Schema.Literals(["read", "edit", "run", "search", "tool", "delegate"])


export const WorkStep = Schema.Struct({
  id: Id,
  turnId: Id,
  kind: StepKind,
  title: Schema.String, // a short summary: "Check git status", "Read context.ts"
  detail: Schema.String, // what the summary stands for (the command, the path, the URL); "" when the title says it all
  tool: Schema.NullOr(Schema.String), // MCP or native tool name
  files: Schema.Array(Schema.String),
  status: Schema.Literals(["running", "waiting", "ok", "error", "refused"]), // waiting: approval pending
  startedAt: Millis,
  durationMs: Schema.NullOr(Schema.Number),
  changes: Schema.Array(FileChange), // edits made in this step; the full patch comes from Workspace (phase 3)
  output: Schema.String // start of the result, truncated
}).annotate({ identifier: "WorkStep" })
export type WorkStep = typeof WorkStep.Type

// ---------- approvals (ARCHITECTURE §9.2) ----------

const ApprovalKind = Schema.Literals(["command", "edit", "tool", "network", "question"]) // question: zorel_ask_user (summary: the question; args: {"options": [...]})
// One agent in a proposal to create agents (zorel_create_agent), as it would be created: what the Builder's panel
// shows and edits (never parsed back from the card's text).
export const ProposedAgent = Schema.Struct({
  name: Schema.String,
  title: Schema.String,
  description: Schema.String,
  instructions: Schema.String,
  model: Schema.String,
  access: Access,
  permissions: AgentPermissions,
  scope: Schema.Literals(["project", "global"]),
  reason: Schema.String // why it's the one ("" when not said)
}).annotate({ identifier: "ProposedAgent" })
export type ProposedAgent = typeof ProposedAgent.Type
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

export const Approval = Schema.Struct({
  id: Id,
  chatId: Id,
  turnId: Schema.NullOr(Id), // null: a routine flow's step asks (runStepId), not a turn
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
  preview: Schema.optional(Schema.String), // exactly what will be done or sent, secrets masked (≤ 2000 characters)
  // Only in `expiredApprovals`: the request ended unanswered at `decidedAt` and nothing was done.
  outcome: Schema.optional(Schema.Literal("expired")),
  decidedAt: Schema.optional(Millis)
}).annotate({ identifier: "Approval" })
export type Approval = typeof Approval.Type

// What the person set on a proposed agent before approving it (the builder's panel): its AI and its powers.
export const AgentOverride = Schema.Struct({
  model: Schema.optional(ModelId),
  accountId: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(200)))),
  effort: Schema.optional(Schema.NullOr(Effort)),
  access: Schema.optional(Access),
  permissions: Schema.optional(AgentPermissions)
}).annotate({ identifier: "AgentOverride" })
export type AgentOverride = typeof AgentOverride.Type

export const ApprovalOutcome = Schema.Literals(["approved", "always", "denied", "expired"])
export type ApprovalOutcome = typeof ApprovalOutcome.Type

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

// ---------- turn context (the "18k context" and the inspector) ----------

const ContextLayer = Schema.Struct({ id: Schema.String, label: Schema.String, tokens: Schema.Number })
export const ContextUsage = Schema.Struct({ layers: Schema.Array(ContextLayer), total: Schema.Number, limit: Schema.Number }).annotate({ identifier: "TurnContext" })
export type ContextUsage = typeof ContextUsage.Type

// ---------- chat events ----------

const ChatSnapshot = Schema.Struct({
  messages: Schema.Array(Message), // since the summary
  turns: Schema.Array(Turn), // in progress and queued
  partial: Schema.Array(Schema.Struct({ turnId: Id, text: Schema.String })), // text so far of the running ones
  steps: Schema.Array(WorkStep), // of the turns in progress
  approvals: Schema.Array(Approval), // open
  status: ChatStatus
})

export const ChatEvent = Schema.TaggedUnion({
  snapshot: { snapshot: ChatSnapshot }, // always first; reconnect = subscribe again
  message: { message: Message }, // your new message (the agent's arrives in turn-completed)
  queued: { turn: Turn },
  "turn-started": { turn: Turn },
  text: { turnId: Id, delta: Schema.String }, // batched every 100 ms or 8 KiB
  reasoning: { turnId: Id, delta: Schema.String },
  "step-started": { step: WorkStep },
  "step-finished": { step: WorkStep },
  approval: { approval: Approval },
  "approval-resolved": { approvalId: Id, outcome: ApprovalOutcome, reason: Schema.NullOr(Schema.String), by: Schema.Literals(["user", "rule", "expiry"]) },
  // reply: back to the agent that handed the work over; limit: the chain stopped; route: picked by the router (reason).
  handoff: { turnId: Id, from: Schema.NullOr(Id), to: Schema.Array(Id), via: Schema.Literals(["mention", "send_message", "start_task", "reply", "limit", "route"]), reason: Schema.optional(Schema.String) },
  failover: { turnId: Id, switch: Switch }, // the turn moves to the next alternative; its partial text is dropped
  "model-switched": { turnId: Id, from: Schema.String, to: Schema.String, resentTokens: Schema.Number, fromCheckpoint: Schema.Boolean },
  learned: { pageIds: Schema.Array(Id), summary: Schema.String },
  // An agent in "auto" memory mode saved facts from this chat on its own: the chat says what, and Undo forgets one
  // (PATCH /api/memories/:id with state "forgotten"). Sent after the chat's consolidation, to anyone subscribed.
  remembered: { memories: Schema.Array(Schema.Struct({ id: Id, scope: Schema.String, text: Schema.String })) },
  "context-usage": { turnId: Id, usage: ContextUsage },
  "turn-completed": { turn: Turn, message: Message },
  "turn-failed": { turn: Turn, message: Schema.NullOr(Message) },
  interrupted: { turn: Turn, message: Schema.NullOr(Message) }, // partial text preserved
  status: { status: ChatStatus },
  // An agent moved to a worktree of its own in this chat (spec 016): another turn was editing its folder.
  worktree: { agentId: Id, worktree: AgentWorktree }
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
  attachmentIds: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_ATTACHMENTS))) // uploaded first (POST /api/chats/:id/attachments)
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
  outcome: Schema.Literals(["nothing", "something", "needs"])
}).annotate({ identifier: "Notice" })
export type Notice = typeof Notice.Type

// A list someone changed (any person, any device): clients read that list again. Only its name travels; the list
// itself comes filtered by what the reader may see.
export const ListChanged = Schema.Struct({ list: Schema.Literals(["projects", "chats", "agents", "teams", "routines", "memories"]) }).annotate({ identifier: "ListChanged" })
export type ListChanged = typeof ListChanged.Type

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
  Rpc.make("decide", { payload: { approvalId: Id, outcome: Schema.Literals(["approved", "always", "denied"]), reason: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))), overrides: Schema.optional(Schema.Array(AgentOverride).check(Schema.isMaxLength(8))) }, error: ApprovalNotFound }),
  Rpc.make("subscribeChat", { payload: { chatId: Id }, success: ChatEvent, error: ChatNotFound, stream: true }),
  Rpc.make("subscribeStatus", { success: ChatStatus, stream: true }), // all chats: sidebar and "Needs you"
  Rpc.make("notices", { success: Notice, stream: true }), // what routines tell the person (spec 012): desktop notifications
  Rpc.make("changes", { success: ListChanged, stream: true }), // lists changed by anyone: read them again
  Rpc.make("approvals", { success: Schema.Array(Approval) }), // open approvals of every chat ("Needs you")
  Rpc.make("expiredApprovals", { success: Schema.Array(Approval) }), // the ones that ended unanswered in the last 24 h
  Rpc.make("runs", { payload: { chatId: Id }, success: Schema.Array(WorkStep) }) // commands the agents ran in this chat (terminal panel)
)

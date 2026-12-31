import { Schema } from "effect"
import { BudgetPeriod } from "./budget"
import { Text } from "./flow"
import { Access, AgentColor, AgentPermissions, ChatPerson, Effort, FailureReason, FailoverList, Id, KnowledgeAccess, MemoryKind, MemoryMode, MemoryScope, MemoryState, ModelId, Name, Short, TOKEN_LIMIT, TimeProfile, ToolMode } from "./entities"

// ---------- inputs ----------

const FolderPath = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(1000))
// `repository`: cloned into `path` (or ~/<repository name>) first, and that folder becomes the project's (clone.ts).
const RepositoryUrl = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(1000))
export const NewProject = Schema.Struct({ name: Name, brief: Text(8000), path: Schema.optional(Schema.NullOr(FolderPath)), repository: Schema.optional(Schema.NullOr(RepositoryUrl)) })
export const ProjectPatch = Schema.Struct({ name: Schema.optional(Name), brief: Schema.optional(Text(8000)), path: Schema.optional(Schema.NullOr(FolderPath)), agentIds: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(8))), teamIds: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(8))), sharedBrowser: Schema.optional(Schema.Boolean), color: Schema.optional(Schema.NullOr(AgentColor)) })
export const AgentTitle = Schema.String.check(Schema.isTrimmed(), Schema.isMaxLength(60))
export const AgentDescription = Text(300)
export const NewAgent = Schema.Struct({ name: Name, title: Schema.optional(AgentTitle), description: Schema.optional(AgentDescription), instructions: Text(8000), model: ModelId, accountId: Schema.optional(Schema.NullOr(Id)), effort: Schema.optional(Schema.NullOr(Effort)), failover: Schema.optional(FailoverList), access: Schema.optional(Access), permissions: Schema.optional(AgentPermissions), memory: Schema.optional(MemoryMode), knowledge: Schema.optional(KnowledgeAccess), color: Schema.optional(Schema.NullOr(AgentColor)), teamIds: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))) })
export const AgentPatch = Schema.Struct({ name: Schema.optional(Name), title: Schema.optional(AgentTitle), description: Schema.optional(AgentDescription), instructions: Schema.optional(Text(8000)), model: Schema.optional(ModelId), accountId: Schema.optional(Schema.NullOr(Id)), effort: Schema.optional(Schema.NullOr(Effort)), failover: Schema.optional(FailoverList), access: Schema.optional(Access), permissions: Schema.optional(AgentPermissions), archived: Schema.optional(Schema.Boolean), tokenBudget: Schema.optional(TOKEN_LIMIT), budgetPeriod: Schema.optional(BudgetPeriod), replyTokens: Schema.optional(TOKEN_LIMIT), memory: Schema.optional(MemoryMode), knowledge: Schema.optional(KnowledgeAccess), color: Schema.optional(Schema.NullOr(AgentColor)), teamIds: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))) }).annotate({ identifier: "AgentPatch" })
// One agent in a proposal to create agents, as it would be created: what the approval card (zorel_create_agent) and
// the New agent form show and edit (never parsed back from the card's text). Re-exported by events.ts.
export const ProposedAgent = Schema.Struct({
  name: Schema.String,
  title: Schema.String,
  description: Schema.String,
  instructions: Schema.String,
  model: Schema.String,
  access: Access,
  permissions: AgentPermissions,
  reason: Schema.String // why it's the one ("" when not said)
}).annotate({ identifier: "ProposedAgent" })
export type ProposedAgent = typeof ProposedAgent.Type
// Spec 042: the platform's "Create agent" drafter. Stateless: the client holds the draft and sends it back (previous)
// with the person's new words (request) and the fields they edited (locked), which the reply never changes.
// model: the client's pick. Nothing is saved; creating is the normal POST /api/agents.
export const DraftLocked = Schema.Struct({
  name: Schema.optional(Name),
  title: Schema.optional(AgentTitle),
  description: Schema.optional(AgentDescription),
  instructions: Schema.optional(Text(8000)),
  model: Schema.optional(ModelId),
  effort: Schema.optional(Schema.NullOr(Effort)),
  access: Schema.optional(Access)
}).annotate({ identifier: "DraftLocked" })
export type DraftLocked = typeof DraftLocked.Type
export const DraftAgentInput = Schema.Struct({
  request: Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(4000)),
  model: ModelId,
  projectId: Schema.optional(Schema.NullOr(Id)), // its connectors are the ones the draft may name
  previous: Schema.optional(Schema.Array(ProposedAgent).check(Schema.isMaxLength(8))),
  locked: Schema.optional(DraftLocked) // applies to the first drafted agent (the form's)
}).annotate({ identifier: "DraftAgentInput" })
export type DraftAgentInput = typeof DraftAgentInput.Type
export const DraftedAgent = Schema.Struct({ ...ProposedAgent.fields, effort: Schema.NullOr(Effort) }).annotate({ identifier: "DraftedAgent" })
export type DraftedAgent = typeof DraftedAgent.Type
const InstructionText = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(8000))
export const ImproveInstructionsInput = Schema.Struct({ model: ModelId, instructions: InstructionText })
export type ImproveInstructionsInput = typeof ImproveInstructionsInput.Type
export const ImproveInstructionsOutput = Schema.Struct({ instructions: InstructionText })

export const DraftAgentOutput = Schema.Struct({ agents: Schema.Array(DraftedAgent) }).annotate({ identifier: "DraftAgentOutput" })
export type DraftAgentOutput = typeof DraftAgentOutput.Type
// The drafter could not give a usable draft (engine down, unusable reply, unknown model). message: for the person.
export class DraftFailed extends Schema.Error<DraftFailed>("zorel/DraftFailed")({ _tag: Schema.tag("DraftFailed"), message: Schema.String, reason: Schema.optionalKey(Schema.Union([FailureReason, Schema.Literals(["invalid_request", "invalid_response", "provider_error"])])), until: Schema.optionalKey(Schema.Number.check(Schema.isInt())) }, { httpApiStatus: 422 }) {}
// Teams (spec 010): a named, ordered group of agents. Organisation only: adding a team to a chat copies its members
// (later changes to the team don't touch the chat); `@handle` routes to the member who fits (router.ts), the first
// when none clearly does. handle: from the name, as an agent's; unique with the agents' in reach.
export const TEAM_MAX = 20
export const AgentTeam = Schema.Struct({ id: Id, projectId: Schema.NullOr(Id), name: Schema.String, handle: Schema.String, agentIds: Schema.Array(Id), createdAt: Schema.Number, updatedAt: Schema.Number }).annotate({ identifier: "AgentTeam" })
export type AgentTeam = typeof AgentTeam.Type
const TeamAgentIds = Schema.Array(Id).check(Schema.isMaxLength(TEAM_MAX))
export const NewAgentTeam = Schema.Struct({ projectId: Schema.NullOr(Id), name: Name, agentIds: TeamAgentIds })
export const AgentTeamPatch = Schema.Struct({ name: Schema.optional(Name), agentIds: Schema.optional(TeamAgentIds) }) // agentIds replaces the list
export const NewChat = Schema.Struct({ people: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))), projectId: Schema.NullOr(Id), agentIds: Schema.Array(Id).check(Schema.isMaxLength(8)), model: ModelId, modelPinned: Schema.optional(Schema.Boolean), accountId: Schema.optional(Schema.NullOr(Id)), effort: Schema.optional(Schema.NullOr(Effort)), access: Schema.optional(Schema.NullOr(Access)) }).annotate({ identifier: "NewChat" })
// Spec 030: the whole list of a channel's people (the creator stays an owner). Only an owner of the channel sends it.
export const ChatPeoplePut = Schema.Struct({ people: Schema.Array(ChatPerson).check(Schema.isMaxLength(50)) }).annotate({ identifier: "ChatPeoplePut" })
export const ChatPatch = Schema.Struct({ resumeAt: Schema.optional(Schema.Null), title: Schema.optional(Name), model: Schema.optional(ModelId), modelPinned: Schema.optional(Schema.Boolean), accountId: Schema.optional(Schema.NullOr(Id)), effort: Schema.optional(Schema.NullOr(Effort)), access: Schema.optional(Schema.NullOr(Access)), agentIds: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(8))) }).annotate({ identifier: "ChatPatch" })
export const NewMemory = Schema.Struct({ scope: MemoryScope, kind: MemoryKind, title: Text(80), text: Short(4000), agents: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))) }).annotate({ identifier: "NewMemory" })
export const MemoryPatch = Schema.Struct({ scope: Schema.optional(MemoryScope), state: Schema.optional(MemoryState), title: Schema.optional(Text(80)), text: Schema.optional(Short(4000)), essential: Schema.optional(Schema.Boolean), agents: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))) })
// stdio: environment variables; http: headers. Values go to the system keychain.
const McpEnv = Schema.Record(Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_-]*$/)), Text(4000))
export const NewMcpServer = Schema.Struct({
  projectId: Schema.NullOr(Id),
  name: Name,
  command: Text(500),
  args: Schema.Array(Text(500)).check(Schema.isMaxLength(30)),
  url: Text(500),
  env: McpEnv,
  mode: ToolMode,
  auth: Schema.optional(Schema.Literals(["none", "oauth"])),
  personal: Schema.optional(Schema.Boolean) // true: the person's own connector (any member), not the team's
})
// The connector's own settings can be edited: name, address or command, arguments and sign-in. Secrets only through env.
// The server checks what the result needs (oauth requires url), since it depends on the stored values too.
export const McpServerPatch = Schema.Struct({
  name: Schema.optional(Name),
  command: Schema.optional(Text(500)),
  args: Schema.optional(Schema.Array(Text(500)).check(Schema.isMaxLength(30))),
  url: Schema.optional(Text(500)),
  auth: Schema.optional(Schema.Literals(["none", "oauth"])),
  mode: Schema.optional(ToolMode),
  enabled: Schema.optional(Schema.Boolean),
  env: Schema.optional(McpEnv) // new secrets (e.g. a fresh token); replaces the whole set, empty clears it
})
export const KeyInput = Schema.Struct({ value: Text(500) }) // empty deletes
// One-time choices recorded on the server (the failover terms warning is shown once).
// failover: the default backup models (§6.1), used by an agent whose own list is empty; empty: no failover.
// nativeSkills: Claude Code and Codex may use their own skills (the person's ~/.claude/skills, plugins, Codex's).
// The numeric limits (maxRunning, maxPerChat, maxOpenTasks, maxAutomaticPerHour, sessionMaxContext) and their bounds: limits.ts.
// memoryModel: the model that learns from chats (summary, memories, the map); "": automatic, each chat's provider's
// small model (ZOREL_MEMORY_MODEL overrides the automatic one).
export const Preferences = Schema.Struct({ failoverTermsAcceptedAt: Schema.NullOr(Schema.Number), failover: FailoverList, paused: Schema.Boolean, nativeSkills: Schema.Boolean, maxRunning: Schema.Number, maxPerChat: Schema.Number, maxOpenTasks: Schema.Number, maxAutomaticPerHour: Schema.Number, sessionMaxContext: Schema.Number, memoryModel: Schema.String, timeProfile: TimeProfile }).annotate({ identifier: "Preferences" })

// Turns (send, events, interrupt, approve): see events.ts (RPC over WebSocket at /rpc).
export const ApprovalDecision = Schema.Struct({ approve: Schema.Boolean, actionHash: Schema.optional(Schema.String) }) // actionHash: the card's own (spec 047)

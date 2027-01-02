// The contract's data shapes, as types only (erased at build time: nothing of Effect reaches the page). Screens import
// their types from `@zorel/client`, never from `@zorel/contracts` (a test in apps/web keeps it so).
import type {
  AgentRun as AgentRunSchema,
  AgentVersion as AgentVersionSchema,
  ContextUsage as ContextUsageSchema
} from "@zorel/contracts"

export type ContextUsage = typeof ContextUsageSchema.Type
export type AgentRun = typeof AgentRunSchema.Type
export type AgentVersion = typeof AgentVersionSchema.Type

export type {
  Agent,
  AgentPermissions,
  AgentTeam,
  AgentTemplate,
  Attachment,
  DraftAgentInput,
  DraftedAgent,
  DraftLocked,
  Chat,
  CliState,
  FailoverTarget,
  FileChange,
  FileSkill,
  McpServer,
  Memory,
  Message,
  ModelInfo,
  Project,
  ProviderAccount,
  Routine,
  Step,
  Switch,
  TemplateCategory,
  ToolInfo,
  Trace,
  TraceRow,
  TracePart,
  TraceTurn,
  UsageSample,
  Wait,
  WorkStep
} from "@zorel/contracts"
export type { Approval, ApprovalOutcome, ChainStop, ChatEvent, ChatStatus } from "@zorel/contracts/events"
export type { ChatState, LiveTurn, Note, Receipt, Thinking } from "@zorel/contracts/chat-state"
export type { AccessGain, ArtifactFolder } from "@zorel/contracts/artifact-folders"
export type { InheritedAccess } from "@zorel/contracts/share"
/** Spec 044: artifacts, as types only (the screens and editors under apps/web/src/artifacts take them from here). */
export type {
  AccessLevel,
  ArtifactChat,
  ArtifactKind,
  ArtifactMeta,
  ArtifactShare,
  ArtifactVersion,
  EditableKind,
  MenuEntry,
  SelectionContext
} from "@zorel/contracts/artifacts"

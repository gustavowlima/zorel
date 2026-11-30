// The contract's data shapes, as types only (erased at build time: nothing of Effect reaches the page). Screens import
// their types from `@zorel/client`, never from `@zorel/contracts` (a test in apps/desktop-tauri keeps it so).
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
  Attachment,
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
  ToolInfo,
  Trace,
  TraceRow,
  TraceTurn,
  UsageSample,
  WorkStep
} from "@zorel/contracts"
export type { Approval, ApprovalOutcome, ChainStop, ChatEvent, ChatStatus } from "@zorel/contracts/events"
export type { ChatState, LiveTurn, Note, Receipt, Thinking } from "@zorel/contracts/chat-state"

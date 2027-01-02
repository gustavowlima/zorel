// The contract's data shapes, as types only (erased at build time: nothing of Effect reaches the page). Components take
// their types from here; the engine calls and the pure rules come from `engine.chats`.
export type {
  Agent,
  Attachment,
  Chat,
  FileChange,
  Memory,
  Message,
  ContextUsage,
  ModelInfo,
  ProviderAccount,
  Step,
  Switch,
  Trace,
  TracePart,
  TraceRow,
  TraceTurn,
  Wait,
  WorkStep
} from "@zorel/client"
export type { Approval, ApprovalOutcome, ChainStop, ChatEvent, ChatStatus } from "@zorel/client"
export type { ChatState, LiveTurn, Note, Receipt, Thinking } from "@zorel/client"

// The engine's shapes this screen reads. Type-only: nothing of the contract's runtime (or Effect) reaches a component.
import type {
  Agent,
  AgentRun,
  AgentVersion,
  AgentPermissions,
  AgentTeam,
  Chat,
  FailoverTarget,
  FileSkill,
  McpServer,
  Memory,
  ModelInfo,
  ProviderAccount,
  Project,
  Routine
} from "@zorel/client"

export type { Agent, AgentRun, AgentVersion, AgentPermissions, AgentTeam, Chat, FailoverTarget, FileSkill, McpServer, Memory, ModelInfo, ProviderAccount, Project, Routine }
export type Access = Agent["access"]
export type Effort = NonNullable<Agent["effort"]>
export type MemoryMode = Agent["memory"]
export type Knowledge = Agent["knowledge"]

// The engine's agents endpoints (spec 036 phase 2). Owned by the agents screens: add typed calls here.
// Besides the agents themselves it holds what the agent page reads around them (models, accounts, connectors, the
// person's skills and memories, its routines and the live status of chats), so the screens get plain Promises.
import {
  Agent,
  type AgentPatch,
  AgentRun,
  AgentTeam,
  AgentVersion,
  Chat,
  DraftAgentOutput,
  DraftFailed,
  type DraftAgentInput,
  type ImproveInstructionsInput,
  ImproveInstructionsOutput,
  FileSkill,
  McpServer,
  Memory,
  ModelInfo,
  Preferences,
  ProviderAccount,
  Project,
  Routine
} from "@zorel/contracts"
import { ChatStatus as ChatStatusSchema } from "@zorel/contracts/events"
import { Schema } from "effect"
import { EngineError, type Client } from "../client"

const decodeDraftFailure = Schema.decodeUnknownOption(Schema.toCodecJson(DraftFailed))

export function agentDraftFailure(error: unknown) {
  const decoded = decodeDraftFailure(error instanceof EngineError ? error.body : null)
  return decoded._tag === "Some" ? decoded.value : undefined
}


/** What an edit sends: any of the profile's fields (the engine validates every one). */
type AgentChanges = typeof AgentPatch.Type
/** A new agent: the engine's defaults fill what is left out. `teamIds` joins it to those teams as it is made. */
type NewAgentInput = { name: string; instructions: string; model: string } & Partial<
  Omit<AgentChanges, "name" | "instructions" | "model" | "archived" | "tokenBudget" | "budgetPeriod" | "replyTokens">
> & { color?: string | null }
type TeamInput = { name?: string; agentIds?: string[] }

const Agents = Schema.Array(Agent)

export const agentsApi = (client: Client) => ({
  list: () => client.get("/api/agents", Agents),
  create: (input: NewAgentInput) => client.post("/api/agents", input, Agent),
  update: (id: string, changes: AgentChanges) => client.patch(`/api/agents/${id}`, changes, Agent),
  remove: (id: string) => client.remove(`/api/agents/${id}`),
  runs: (id: string) => client.get(`/api/agents/${id}/runs`, Schema.Array(AgentRun)),
  versions: (id: string) => client.get(`/api/agents/${id}/versions`, Schema.Array(AgentVersion)),
  restore: (id: string, n: number) => client.post(`/api/agents/${id}/versions/${n}/restore`, {}, Agent),
  /** Spec 042: a draft of new agents from the person's words. Stateless: send back `previous` and the fields the person
   * edited as `locked` (the reply never changes those). Saves nothing; create with `create`. Fails with DraftFailed. */
  improveInstructions: (input: ImproveInstructionsInput) => client.post("/api/agents/improve-instructions", input, ImproveInstructionsOutput),
  draft: (input: DraftAgentInput) => client.post("/api/agents/draft", input, DraftAgentOutput),
  teams: () => client.get("/api/teams", Schema.Array(AgentTeam)),
  createTeam: (input: { projectId: string | null; name: string; agentIds: string[] }) => client.post("/api/teams", input, AgentTeam),
  updateTeam: (id: string, changes: TeamInput) => client.patch(`/api/teams/${id}`, changes, AgentTeam),
  removeTeam: (id: string) => client.remove(`/api/teams/${id}`),

  // What the page reads around an agent.
  projects: () => client.get("/api/projects", Schema.Array(Project)),
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  /** A chat with one agent ("Chat with"): a channel of its own, on its model. */
  createChat: (agent: { id: string; model: string }) =>
    client.post("/api/chats", { projectId: null, agentIds: [agent.id], model: agent.model }, Chat),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  connectors: () => client.get("/api/mcp", Schema.Array(McpServer)),
  preferences: () => client.get("/api/preferences", Preferences),
  /** "I understand": the terms of two subscriptions of one provider, accepted once. */
  acceptFailoverTerms: () => client.post("/api/preferences/failover-terms", {}, Preferences),
  memories: () => client.get("/api/memories", Schema.Array(Memory)),
  /** A Zorel skill (or fact): who sees it, or forgotten. */
  patchMemory: (id: string, changes: { agents?: string[]; state?: "forgotten" }) => client.patch(`/api/memories/${id}`, changes, Memory),
  fileSkills: () => client.get("/api/skills/files", Schema.Array(FileSkill)),
  setFileSkill: (path: string, agents: string[]) => client.patch("/api/skills/files", { path, enabled: true, agents }, Schema.Array(FileSkill)),
  routines: () => client.get("/api/routines", Schema.Array(Routine)),
  runRoutine: (id: string) => client.post(`/api/routines/${id}/run`, {}, Schema.Unknown),
  setRoutineEnabled: (id: string, enabled: boolean) => client.patch(`/api/routines/${id}`, { enabled }, Routine),
  /** The status of every chat, live: the first items are the current ones. Returns the stop function. */
  statuses: (onItem: (status: ChatStatus) => void) => client.stream("subscribeStatus", undefined, ChatStatusSchema, onItem)
})

export type ChatStatus = typeof ChatStatusSchema.Type

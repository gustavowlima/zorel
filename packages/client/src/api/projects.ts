// The engine's projects endpoints (spec 036 phase 2): the project's data, the agents, teams and chats its page names, the
// connectors only it gets (Tools tab) and, on a team server, who belongs to it.
import { Agent, AgentTeam, Chat, McpServer, Project, ProjectRepository, ToolInfo } from "@zorel/contracts"
import { ChatStatus } from "@zorel/contracts/events"
import { Schema } from "effect"
import type { Client } from "../client"

/** What a project's connector Test says: why it did not connect, or the tools it offers. */
const McpTools = Schema.Struct({ tools: Schema.Array(ToolInfo), error: Schema.NullOr(Schema.String) })
type McpTools = typeof McpTools.Type

/** The fields a project's page saves (the engine's ProjectPatch). `path: null` clears the folder. */
export interface ProjectPatch {
  name?: string
  brief?: string
  path?: string | null
  agentIds?: string[]
  teamIds?: string[]
  sharedBrowser?: boolean
  /** Its folder's colour, one an agent can have; null clears it. */
  color?: string | null
}

/** A custom connector as the engine creates it (the engine's NewMcpServer). */
export interface NewConnector {
  projectId: string | null
  name: string
  command: string
  args: string[]
  url: string
  env: Record<string, string>
  mode: "read" | "approve" | "auto"
  auth: "none" | "oauth"
}

interface McpPatch {
  enabled?: boolean
  mode?: "read" | "approve" | "auto"
}

// Team servers only (GET /api/team and /api/team/projects/:id/members are not in the contract's HttpApi): the pieces this
// page reads. A local engine has no such route and answers 404.
export const Team = Schema.Struct({
  me: Schema.Struct({ role: Schema.String }),
  members: Schema.Array(Schema.Struct({ userId: Schema.String, name: Schema.String, role: Schema.String }))
})
export type Team = typeof Team.Type
const Members = Schema.Struct({ members: Schema.Array(Schema.String) })

export const projectsApi = (client: Client) => ({
  list: () => client.get("/api/projects", Schema.Array(Project)),
  /** Saves some fields of a project; a folder the engine refuses comes back as an EngineError whose body says why. */
  update: (id: string, patch: ProjectPatch) => client.patch(`/api/projects/${encodeURIComponent(id)}`, patch, Project),
  /** The web address of the repository the project's folder follows; `url: null` without one. */
  repository: (id: string) => client.get(`/api/projects/${encodeURIComponent(id)}/repository`, ProjectRepository),
  agents: () => client.get("/api/agents", Schema.Array(Agent)),
  teams: () => client.get("/api/teams", Schema.Array(AgentTeam)),
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  /** The state of every chat as it changes (the first items are the current ones); returns the stop function. */
  statuses: (onItem: (status: ChatStatus) => void) => client.stream("subscribeStatus", undefined, ChatStatus, onItem),
  /** Every connector (the project's are picked out by the screen). */
  connectors: () => client.get("/api/mcp", Schema.Array(McpServer)),
  addConnector: (body: NewConnector) => client.post("/api/mcp", body, McpServer),
  patchConnector: (id: string, patch: McpPatch) => client.patch(`/api/mcp/${encodeURIComponent(id)}`, patch, McpServer),
  removeConnector: (id: string) => client.remove(`/api/mcp/${encodeURIComponent(id)}`),
  /** Test: connects and lists the tools, or says why not. */
  testConnector: (id: string) => client.get(`/api/mcp/${encodeURIComponent(id)}/tools`, McpTools),
  /** OAuth sign-in: the page to open in the browser (null: nothing to open). */
  signInConnector: (id: string) => client.post(`/api/mcp/${encodeURIComponent(id)}/sign-in`, {}, Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) })),
  team: () => client.get("/api/team", Team),
  projectMembers: (id: string) => client.get(`/api/team/projects/${encodeURIComponent(id)}/members`, Members),
  setMember: (projectId: string, personId: string, member: boolean) =>
    client.put(`/api/team/projects/${encodeURIComponent(projectId)}/members`, { personId, member }, Schema.Unknown)
})

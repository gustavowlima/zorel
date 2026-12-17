// The shapes of the engine's answers this screen reads (the contracts' types, which components import as types only).
export type { Agent, AgentTeam, Chat, McpServer, Project, ToolInfo } from "@zorel/client"
export type { ChatStatus } from "@zorel/client"

/** A team server's people (GET /api/team): who I am here and who else belongs. */
export interface Team {
  readonly me: { readonly role: string }
  readonly members: ReadonlyArray<{ readonly userId: string; readonly name: string; readonly role: string }>
}

// What a turn's tool handlers work with: the turn (chat, row, agent), how a step is shown and kept, what the agent may
// reach, and the runtime core. Made once per turn by openTools (open.ts); every handler gets the same one.
import type { Agent, Chat, Step } from "@zorel/contracts"
import type { WorkStep } from "@zorel/contracts/events"
import type { Effect } from "effect"
import type { Repository, TurnRow } from "../db"
import type { permissionsOf } from "#server/access/permissions"
import type { RuntimeCore } from "../runtime/core"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import type { ConnectorView, ToolDef } from "#server/connectors/tools"
import type { ArtifactsPort } from "./artifacts"
import type { BoardAccess, RefsPort } from "./boards"
import type { CommentsPort } from "./comments"
import type { DocsPort } from "./docs"
import type { SheetHost } from "./sheets"
import type { TableHost } from "./tables"
import type { ToolEffect } from "./tool-effects"

export type ToolResult = CallToolResult
export interface McpRoute {
  readonly server: string
  readonly name: string // the connector's, as this turn tells it from another of the same name
  readonly tool: string
  readonly approve: boolean
  readonly writes: boolean
  readonly alwaysKey: string | null // null: this call can only be allowed once
  readonly channel: boolean // a person's own connector used in a shared channel: every call asks, and the card says where the answer shows
}

/** The doors from the artifact tools to the live rooms and ArtifactService (live/agent-tools.ts backs them). Each tool family answers "not available" without its own. */
export interface ToolPorts {
  readonly docs?: DocsPort
  readonly sheets?: SheetHost
  readonly boards?: BoardAccess
  readonly tables?: TableHost
  readonly comments?: CommentsPort
  readonly artifacts?: ArtifactsPort
  /** Resolves references as the person (or agent) acting: the same access check as the web. Absent = embeds unavailable. */
  readonly refs?: RefsPort
}
/** What the live core registers with the runtime: the ports and the end of a turn's holds. */
export interface ArtifactPorts extends ToolPorts {
  finishTurn(turnId: string): Effect.Effect<void>
}

export interface TurnToolCtx {
  readonly rt: RuntimeCore
  readonly ports: ToolPorts // the artifact tools' doors (docs, sheets, boards, general), made with the live rooms
  readonly chat: Chat
  readonly row: TurnRow
  readonly agent: Agent | undefined
  readonly person: string // whose message started the turn (spec 014)
  readonly role?: "owner" | "admin" | "member" // only a program the person connected (spec 064) sets it: it reaches what they do; a turn stays at a member's reach
  readonly connectors: ConnectorView // the accounts of whoever asked (spec 030)
  readonly mem: Repository // the memory tools hear and keep this person's facts
  readonly browserProfile: string
  readonly perms: ReturnType<typeof permissionsOf>
  readonly askFirst: boolean // the turn works at "ask"
  readonly apps: NonNullable<ReturnType<typeof permissionsOf>["apps"]> // the person's computer apps given to this agent (spec 008)
  readonly routes: ReadonlyMap<string, McpRoute> // exposed MCP tool name → its server and rules
  readonly mcpDefs: ReadonlyArray<ToolDef> // the tools found on demand (a big service's); the others are listed
  readonly deferred: boolean // some MCP tools are found on demand (zorel_find_tools / zorel_use_tool)
  readonly pagesRead: Map<string, number> // page id → its updatedAt when this chat read it (staleWrite)
  // `keep` saves a finished step on the reply; `onWrite`: a tool that writes is about to run (no failover after it).
  readonly keep: (s: Step) => void
  readonly onWrite: () => void
  readonly step: (title: string, tool: string, detail?: string, args?: unknown) => Effect.Effect<WorkStep>
  readonly finish: (s: WorkStep, status: WorkStep["status"], output?: string, cap?: number) => Effect.Effect<WorkStep>
  // The turn's whole tool call (allow-list, then dispatch): zorel_use_tool goes through it again.
  readonly call: (name: string, args: Record<string, unknown>) => ToolEffect
}

export type TurnToolHandler = (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) => ToolEffect
// One family of tools: the names it answers and its handler.
export interface TurnToolModule {
  readonly defs: ReadonlyArray<{ readonly name: string }>
  readonly handle: TurnToolHandler
}

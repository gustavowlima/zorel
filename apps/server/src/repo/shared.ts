// Row mappers and small helpers every repository section shares.
import type { Agent, Attachment, McpServer, Memory, Message, RoutineDelivery, RoutineRunIn, RoutineTell } from "@zorel/contracts"
import type { Approval, Turn, WorkStep } from "@zorel/contracts/events"
import { and, eq, getTableColumns, inArray, ne, or, sql } from "drizzle-orm"
import * as Drizzle from "drizzle-orm/effect-sqlite-bun"
import type { Effect } from "effect"
import { type AgentProfile, type ApprovalWords, agents, type pages, type routineRuns, type routineRunSteps, type routines, type approvals, type attachments, type mcpServers, memories, type messages, type providerAccounts, type steps, type turns, type tasks } from "../schema"

// An agent row as the contract has it: the unused project_id column (spec 041, schema.ts HACK) left out.
const { projectId: _unusedScope, ...agentCols } = getTableColumns(agents)
export const agentColumns = agentCols

// The part of an agent a version keeps (everything but its id, project and creation time).
export const profileOf = (a: Agent): AgentProfile => ({
  name: a.name, title: a.title, description: a.description, instructions: a.instructions, model: a.model,
  accountId: a.accountId, effort: a.effort, failover: a.failover, access: a.access, permissions: a.permissions, memory: a.memory, knowledge: a.knowledge
})

// Monotonic clock: two messages in the same ms still stay ordered (the summary cuts by `at`).
let last = 0
export const now = () => (last = Math.max(Date.now(), last + 1))

export type Row = Record<string, any>
// memoryIds stays on the server (the memory scorecard): the client never sees which facts a reply had.
export const toMessage = (r: typeof messages.$inferSelect, files: ReadonlyArray<Attachment> = []): Message => {
  const { memoryIds: _, ...rest } = r
  return { ...rest, steps: JSON.parse(r.steps), attachments: files }
}
export type AttachmentRow = typeof attachments.$inferSelect
export const toMcpServer = (r: typeof mcpServers.$inferSelect): McpServer => ({ ...r, args: JSON.parse(r.args), envKeys: JSON.parse(r.envKeys) })
export const toMemory = (r: typeof memories.$inferSelect): Memory => {
  const { normalized: _, owner: _o, audience: _a, keywords: _k, ...m } = r
  return m
}
// A skill an agent sees: its own (agent scope), one for everyone (no agents listed) or one listing it. `forAgent`
// null is no agent at all (a solo chat): only the ones for everyone.
export const seenBy = (forAgent: string | null) =>
  forAgent
    ? sql`(${memories.scope} LIKE 'agent:%' OR ${memories.agents} = '[]' OR EXISTS (SELECT 1 FROM json_each(${memories.agents}) WHERE value = ${forAgent}))`
    : sql`(${memories.scope} LIKE 'agent:%' OR ${memories.agents} = '[]')`
// Raw row (hand-written SQL, snake_case columns) from the FTS search.
export const memoryRow = (r: Row): Memory => ({
  id: r.id, scope: r.scope, kind: r.kind, title: r.title, text: r.text, state: r.state, origin: r.origin, chatId: r.chat_id, agentId: r.agent_id ?? null,
  essential: !!r.essential, agents: JSON.parse(r.agents ?? "[]"), createdAt: r.created_at, confirmedAt: r.confirmed_at
})
// Memories in these scopes that this owner may hear: about the person (user scope), only their own.
export const heard = (scopes: ReadonlyArray<string>, owner: string) =>
  and(inArray(memories.scope, [...scopes]), or(ne(memories.scope, "user"), eq(memories.owner, owner)))
export const toTurn = (r: typeof turns.$inferSelect): Turn => ({
  id: r.id, chatId: r.chatId, agentId: r.agentId, model: r.model, accountId: r.accountId, clientId: r.clientId, state: r.state,
  startedAt: r.startedAt, endedAt: r.endedAt, firstTokenAt: r.firstTokenAt, error: r.error,
  usage: { inputTokens: r.inputTokens, outputTokens: r.outputTokens, cachedTokens: r.cachedTokens }
})
// A step's line is absent when unknown (the contract's optional field), not null.
export const toStep = ({ line, args: _args, ...r }: typeof steps.$inferSelect): WorkStep => ({ ...r, files: JSON.parse(r.files), changes: JSON.parse(r.changes), ...(line !== null && { line }) })
export const toApproval = (r: typeof approvals.$inferSelect): Approval => ({
  id: r.id, chatId: r.chatId, turnId: r.turnId, runStepId: r.runStepId, stepId: r.stepId, agentId: r.agentId, kind: r.kind, tool: r.tool,
  summary: r.summary, args: r.args, cwd: r.cwd, alwaysKey: r.alwaysKey, proposal: r.proposal ?? null, createdAt: r.createdAt, expiresAt: r.expiresAt,
  ...(r.words && { title: r.words.title, ...(r.words.consequence && { consequence: r.words.consequence }), ...(r.words.actionLabel && { actionLabel: r.words.actionLabel }) }),
  ...(r.actionHash !== null && { actionHash: r.actionHash }),
  ...(r.preview !== null && { preview: r.preview }),
  ...(r.review && { review: r.review }),
  ...(r.outcome === "expired" && r.decidedAt !== null && { outcome: "expired" as const, decidedAt: r.decidedAt })
})
// What a new card carries besides the contract's fields: the plain words, stored together.
export type NewApproval = Omit<Approval, "id" | "createdAt" | "title" | "consequence" | "actionLabel" | "preview" | "review" | "outcome" | "decidedAt"> & {
  readonly words?: ApprovalWords | undefined
  readonly actionHash?: string | null | undefined
  readonly preview?: string | undefined
}
export type TurnRow = typeof turns.$inferSelect
export type RunRow = typeof routineRuns.$inferSelect
export type RoutineRow = typeof routines.$inferSelect
export type StepRow = typeof routineRunSteps.$inferSelect
export type RoutineSettings = { onDayStart: boolean; lookFirst: boolean; delivery: RoutineDelivery; tell: RoutineTell; urgent: boolean; runIn: RoutineRunIn; runChatId: string | null }
export const ROUTINE_DEFAULTS: RoutineSettings = { onDayStart: false, lookFirst: false, delivery: { channels: ["notify"] }, tell: "something", urgent: false, runIn: "own", runChatId: null }
export type AccountRow = typeof providerAccounts.$inferSelect
export const defined = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

export const makeDb = Drizzle.makeWithDefaults()
export type Db = Effect.Success<typeof makeDb>

// A task row as the API returns it: its project and the title of the chat it came from.
export const taskView = (r: { task: typeof tasks.$inferSelect; projectId: string | null; chatTitle: string }) => ({ ...r.task, projectId: r.projectId, chatTitle: r.chatTitle })

export type RefKind = "turns" | "approvals" | "routines" | "memories" | "pages" | "agents" | "tasks"
export type Ref = { chatId?: string | null; scope?: string; owner?: string; projectId?: string | null }
export type PageRow = typeof pages.$inferSelect

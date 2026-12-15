// The engine's routines endpoints (spec 036 phase 2): the routines, their runs and week, a routine's flow (steps), the
// tests of a trigger, a step and a destination, and the connectors' catalog the flow editor picks tools from.
import { Approval } from "@zorel/contracts/events"
import {
  CatalogTool,
  Chat,
  FlowGraph,
  McpServer,
  type NewRoutine,
  Page,
  Preferences,
  Routine,
  RoutineRun,
  RoutineWeek,
  RunStep,
  TriggerTest
} from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client.ts"

const Version = Schema.Struct({ version: Schema.Number })
const RoutineFlow = Schema.Struct({ version: Schema.NullOr(Schema.Number), graph: FlowGraph })
const StepTest = Schema.Struct({ output: Schema.String, dry: Schema.Boolean, error: Schema.NullOr(Schema.String) })
const RunDetail = Schema.Struct({ run: RoutineRun, steps: Schema.Array(RunStep) })
const Catalog = Schema.Struct({ tools: Schema.Array(CatalogTool), error: Schema.NullOr(Schema.String) })
const Options = Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String }))
const Text = Schema.Struct({ text: Schema.String })

/** A routine's changeable settings: only what is present changes. */
interface RoutinePatchBody {
  name?: string
  prompt?: string
  cron?: string | null
  webhook?: boolean
  enabled?: boolean
  onDayStart?: boolean
  lookFirst?: boolean
  delivery?: { channels: string[]; pageId?: string; connectors?: unknown[] }
  tell?: "every" | "something" | "brief"
  urgent?: boolean
  runIn?: "own" | "chat" | "new"
  runChatId?: string | null
}

const enc = encodeURIComponent

export const routinesApi = (client: Client) => ({
  list: () => client.get("/api/routines", Schema.Array(Routine)),
  create: (body: typeof NewRoutine.Type | Record<string, unknown>) => client.post("/api/routines", body, Routine),
  update: (id: string, patch: RoutinePatchBody) => client.patch(`/api/routines/${enc(id)}`, patch, Routine),
  remove: (id: string) => client.remove(`/api/routines/${enc(id)}`),
  /** Starts a run now; it fails when the engine did not take it. */
  run: (id: string) => client.post(`/api/routines/${enc(id)}/run`, {}, Schema.Unknown),
  /** Newest first, 50 a page; `before` is the last loaded run's createdAt. */
  history: (id: string, before?: number) =>
    client.get(`/api/routines/${enc(id)}/runs${before === undefined ? "" : `?before=${Math.trunc(before)}`}`, Schema.Array(RoutineRun)),
  clearHistory: (id: string) => client.remove(`/api/routines/${enc(id)}/runs`),
  /** The runs and the coming ones between two instants (epoch ms). */
  week: (from: number, to: number) => client.get(`/api/routine-runs?from=${Math.trunc(from)}&to=${Math.trunc(to)}`, RoutineWeek),
  flow: (id: string) => client.get(`/api/routines/${enc(id)}/flow`, RoutineFlow),
  flowVersion: (id: string, version: number) => client.get(`/api/routines/${enc(id)}/flow/versions/${version}`, RoutineFlow),
  /** Saves the steps as a new version on top of `baseVersion`; a stale base is a FlowConflict (HTTP 409). */
  saveFlow: (id: string, graph: unknown, baseVersion: number | null) =>
    client.put(`/api/routines/${enc(id)}/flow`, { graph, baseVersion }, Version),
  testStep: (id: string, graph: unknown, nodeId: string) => client.post(`/api/routines/${enc(id)}/flow/test-step`, { graph, nodeId }, StepTest),
  testTrigger: (id: string, graph: unknown) => client.post(`/api/routines/${enc(id)}/flow/test-trigger`, { graph }, TriggerTest),
  /** The same for a routine not made yet. */
  testNewTrigger: (agentId: string, prompt: string, trigger: unknown) =>
    client.post("/api/routines/test-trigger", { agentId, prompt, trigger }, TriggerTest),
  testDelivery: (id: string, destination: Record<string, unknown>) =>
    client.post(`/api/routines/${enc(id)}/delivery/test`, destination, StepTest),
  runDetail: (id: string, runId: string) => client.get(`/api/routines/${enc(id)}/runs/${enc(runId)}`, RunDetail),
  stepOutput: (id: string, runId: string, stepId: string) =>
    client.get(`/api/routines/${enc(id)}/runs/${enc(runId)}/steps/${enc(stepId)}/output`, Text),
  /** A write that may have gone out when Zorel stopped: send it again, skip it, or stop the run. */
  resolveStep: (id: string, runId: string, stepId: string, choice: "again" | "skip" | "stop") =>
    client.post(`/api/routines/${enc(id)}/runs/${enc(runId)}/resolve`, { stepId, choice }, Schema.Unknown),

  // What the screens around a routine read: the connectors and their tools, the pages and chats a run can use, the
  // person's time and which chats wait for an answer.
  servers: () => client.get("/api/mcp", Schema.Array(McpServer)),
  catalog: (serverId: string, agentId: string) => client.get(`/api/mcp/${enc(serverId)}/catalog?agentId=${enc(agentId)}`, Catalog),
  /** The choices a read tool lists for a field that holds an id (POST …/options). */
  options: (serverId: string, tool: string) => client.post(`/api/mcp/${enc(serverId)}/options`, { tool, args: {} }, Options),
  pages: () => client.get("/api/pages", Schema.Array(Page)),
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  time: () => client.get("/api/preferences", Preferences).then((p) => p.timeProfile),
  /** The chats with an approval open (a routine in one is "waiting"). */
  waitingChats: () => client.rpc("approvals", undefined, Schema.Array(Approval)).then((list) => list.map((a) => a.chatId))
})

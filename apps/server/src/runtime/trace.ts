// Spec 035: one answer's trace — its turn, or its round of hand-offs — ready to draw. The server builds every line
// (kind, span, the slowest one) and says why each agent is there; the clients only lay it out and word it (a row's
// title is the step's own words; model, estimated and switch rows have none: the client names them by kind).
import { type Trace, type TraceRow, type TraceWhy, PASS_TOOL_NAME, type WorkStep } from "@zorel/contracts"
import type { TurnRow } from "#server/db"
import type { modelCalls } from "#server/schema"
import type { Team } from "./trace-team"

type CallRow = typeof modelCalls.$inferSelect
type Row = TraceRow

const FALLBACK = "fallback:"

export const whyOf = (t: Pick<TurnRow, "roundOf" | "routeNote">, rows: ReadonlyArray<Pick<TurnRow, "id" | "agentId">>): TraceWhy =>
  t.roundOf
    ? { kind: "asked", agentId: rows.find((r) => r.id === t.roundOf)?.agentId ?? null }
    : t.routeNote?.startsWith(FALLBACK)
      ? { kind: "fallback" }
      : t.routeNote
        ? { kind: "router", note: t.routeNote }
        : { kind: "you" }

// A step's line: a pass, a wait for your approval, a failure, or a tool. Timing rows ("thought", "reply") aren't lines.
const STEP_KIND: ReadonlyArray<[(s: WorkStep) => boolean, Row["kind"]]> = [
  [(s) => s.tool === PASS_TOOL_NAME, "pass"],
  [(s) => s.status === "waiting", "wait"],
  [(s) => s.status === "error", "failed"]
]
const stepKind = (s: WorkStep): Row["kind"] => STEP_KIND.find(([hit]) => hit(s))?.[1] ?? "tool"
const NOT_LINES = new Set(["thought", "reply"])

function rowsOf(t: TurnRow, calls: ReadonlyArray<CallRow>, steps: ReadonlyArray<WorkStep>, at: number): Row[] {
  const begin = t.startedAt ?? at
  const fromCalls = calls.map((c, i): Row => ({
    kind: c.estimated ? "estimated" : "model", title: "", startedAt: c.startedAt, endedAt: c.endedAt, slowest: false,
    call: { seq: i + 1, of: calls.length, data: { model: c.model, startedAt: c.startedAt, firstTokenAt: c.firstTokenAt, endedAt: c.endedAt, inputTokens: c.inputTokens, outputTokens: c.outputTokens, cachedTokens: c.cachedTokens, cost: c.cost, estimated: c.estimated } },
    stepId: null, switch: null
  }))
  const fromSteps = steps.filter((s) => !NOT_LINES.has(s.tool ?? "")).map((s): Row => ({
    kind: stepKind(s), title: s.title || s.detail, startedAt: s.startedAt, endedAt: s.startedAt + (s.durationMs ?? (s.status === "running" || s.status === "waiting" ? at - s.startedAt : 0)), slowest: false,
    call: null, stepId: s.id, switch: null
  }))
  const fromSwitches = t.switches.map((sw): Row => ({ kind: "switch", title: "", startedAt: begin, endedAt: begin, slowest: false, call: null, stepId: null, switch: sw }))
  return [...fromSwitches, ...fromCalls, ...fromSteps].sort((a, b) => a.startedAt - b.startedAt)
}

// rows: the trace's turns (the team's, the round's, or the one turn); at: now, where what still runs ends.
export function buildTrace(turnId: string, rows: ReadonlyArray<TurnRow>, calls: ReadonlyArray<CallRow>, steps: ReadonlyArray<WorkStep>, at: number, team?: Team): Trace {
  const sorted = [...rows].sort((a, b) => (a.startedAt ?? a.createdAt) - (b.startedAt ?? b.createdAt))
  const lines = new Map(sorted.map((t) => [t.id, rowsOf(t, calls.filter((c) => c.turnId === t.id), steps.filter((s) => s.turnId === t.id), at)]))
  const all = [...lines.values()].flat()
  const longest = all.reduce<Row | undefined>((a, r) => (r.endedAt - r.startedAt > (a ? a.endedAt - a.startedAt : 0) ? r : a), undefined)
  const starts = [...sorted.flatMap((t) => (t.startedAt === null ? [] : [t.startedAt])), ...all.map((r) => r.startedAt)]
  const ends = [...sorted.map((t) => t.endedAt ?? at), ...all.map((r) => r.endedAt)]
  const from = starts.length ? Math.min(...starts) : at
  const to = ends.length ? Math.max(...ends) : at
  const sum = (f: (r: TurnRow) => number) => rows.reduce((n, r) => n + f(r), 0)
  return {
    turnId,
    at,
    from,
    to,
    ...(team && { parts: team.parts }),
    turns: sorted.map((t) => ({
      id: t.id,
      agentId: t.agentId,
      state: t.state,
      startedAt: t.startedAt,
      endedAt: t.endedAt,
      error: t.error,
      askedBy: t.roundOf ?? team?.askers.get(t.id)?.turnId ?? null,
      routeNote: t.routeNote,
      switches: t.switches,
      calls: lines.get(t.id)!.flatMap((r) => (r.call ? [r.call.data] : [])),
      steps: steps.filter((s) => s.turnId === t.id),
      why: team?.askers.has(t.id) ? { kind: "asked" as const, agentId: team.askers.get(t.id)!.agentId } : whyOf(t, sorted),
      ...(team?.later.has(t.id) && { goesOn: true }),
      rows: lines.get(t.id)!.map((r) => (r === longest && all.length > 1 ? { ...r, slowest: true } : r))
    })),
    durationMs: to - from,
    cost: sum((r) => r.cost ?? 0),
    inputTokens: sum((r) => r.inputTokens),
    outputTokens: sum((r) => r.outputTokens),
    cachedTokens: sum((r) => r.cachedTokens),
    modelCalls: calls.length,
    toolCalls: all.filter((r) => r.kind === "tool" || r.kind === "failed" || r.kind === "wait").length,
    errors: rows.filter((r) => r.state === "failed").length + all.filter((r) => r.kind === "failed").length
  }
}

import { expect, test } from "bun:test"
import type { WorkStep } from "@zorel/contracts"
import type { TurnRow } from "./db.ts"
import { buildTrace } from "./trace.ts"

const turn = (id: string, over: Partial<TurnRow> = {}): TurnRow =>
  ({ id, chatId: "c", agentId: `agent-${id}`, model: "x/y", accountId: null, clientId: null, state: "completed", depth: 0, route: false, routeTeamId: null, outside: false, personId: null, createdAt: 0, startedAt: 0, endedAt: 10_000, firstTokenAt: null, error: null, partialText: "", messageId: null, inputTokens: 10, outputTokens: 5, cachedTokens: 0, switches: [], cost: 0.1, treeBefore: null, treeAfter: null, roundOf: null, taskId: null, roundState: null, roundProgress: false, routeNote: null, ...over }) as TurnRow
const step = (id: string, turnId: string, startedAt: number, durationMs: number | null, over: Partial<WorkStep> = {}): WorkStep =>
  ({ id, turnId, kind: "run", title: id, detail: "", tool: "Bash", files: [], status: "ok", startedAt, durationMs, changes: [], output: "", ...over })
const call = (turnId: string, seq: number, startedAt: number, endedAt: number, estimated = false) =>
  ({ id: `${turnId}-${seq}`, turnId, seq, model: "x/y", accountId: null, startedAt, firstTokenAt: null, endedAt, inputTokens: 1, outputTokens: 1, cachedTokens: 0, cost: null, estimated })

test("a round's trace: lines by kind on one axis, the slowest marked, running ends at `at`, why each agent is there", () => {
  const asker = turn("t1", { roundState: "closed", routeNote: "fallback: unreadable answer" })
  const mate = turn("t2", { startedAt: 4000, endedAt: null, state: "running", roundOf: "t1" })
  const steps = [step("read", "t1", 3000, 500), step("think", "t1", 0, 100, { tool: "thought" }), step("sql", "t2", 5000, 1500, { status: "error" }), step("ask", "t2", 6000, null, { status: "waiting" }), step("pass", "t2", 7000, 10, { tool: "zorel_pass" })]
  const tr = buildTrace("t2", [mate, asker], [call("t1", 0, 0, 3000), call("t2", 0, 4000, 9000, true)], steps, 20_000)
  expect(tr.turns.map((t) => t.id)).toEqual(["t1", "t2"])
  expect(tr.turns.map((t) => t.why)).toEqual([{ kind: "fallback" }, { kind: "asked", agentId: "agent-t1" }])
  expect(tr.turns[0]!.rows.map((r) => r.kind)).toEqual(["model", "tool"])
  expect(tr.turns[1]!.rows.map((r) => r.kind)).toEqual(["estimated", "failed", "wait", "pass"])
  expect(tr.turns[1]!.rows.find((r) => r.kind === "wait")!.endedAt).toBe(20_000)
  expect(tr.turns.flatMap((t) => t.rows).filter((r) => r.slowest).map((r) => r.kind)).toEqual(["wait"])
  expect([tr.from, tr.to, tr.durationMs]).toEqual([0, 20_000, 20_000])
  expect([tr.modelCalls, tr.toolCalls, tr.errors]).toEqual([2, 3, 1])
})

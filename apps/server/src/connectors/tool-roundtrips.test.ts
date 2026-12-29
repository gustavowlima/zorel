import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { analyzeRoundtrips, formatRoundtrips } from "./tool-roundtrips"
import { DECLINED, findAttributes, useOutcome } from "#server/turn-tools/connectors"
import { textResult } from "./tools"

const NOW = 1_800_000_000_000
const DAY = 86_400_000

function fixture() {
  const db = new Database(":memory:")
  db.run("CREATE TABLE turns (id TEXT PRIMARY KEY, chat_id TEXT, state TEXT, created_at INTEGER, started_at INTEGER, ended_at INTEGER)")
  db.run("CREATE TABLE steps (id TEXT PRIMARY KEY, turn_id TEXT, kind TEXT, tool TEXT, status TEXT, started_at INTEGER, duration_ms INTEGER)")
  db.run("CREATE TABLE model_calls (id TEXT PRIMARY KEY, turn_id TEXT, estimated INTEGER)")
  let n = 0
  const turn = (id: string, chat: string, state: string, ageDays: number, ms: number) => db.run("INSERT INTO turns VALUES (?, ?, ?, ?, ?, ?)", [id, chat, state, NOW - ageDays * DAY, NOW - ageDays * DAY, NOW - ageDays * DAY + ms])
  const step = (turnId: string, tool: string, status: string, ms: number, kind = "tool") => db.run("INSERT INTO steps VALUES (?, ?, ?, ?, ?, ?, ?)", [`s${n++}`, turnId, kind, tool, status, n, ms])
  const requests = (turnId: string, count: number, estimated: 0 | 1) => { for (let i = 0; i < count; i++) db.run("INSERT INTO model_calls VALUES (?, ?, ?)", [`m${n++}`, turnId, estimated]) }
  return { db, turn, step, requests }
}

test("the report counts connector calls per turn, repeats within a chat, failures and the time spent in them", () => {
  const { db, turn, step, requests } = fixture()
  turn("a", "c1", "completed", 1, 10_000); step("a", "github__list_issues", "ok", 1000); step("a", "github__get_issue", "ok", 2000); requests("a", 3, 0)
  turn("b", "c1", "completed", 1, 4000); step("b", "github__list_issues", "ok", 500); requests("b", 2, 0)
  turn("c", "c2", "failed", 2, 6000); step("c", "x__a", "ok", 1000); step("c", "x__b", "refused", 1000); step("c", "x__a", "error", 1000); requests("c", 4, 1)
  turn("d", "c3", "completed", 1, 1000); step("d", "Bash", "ok", 10); step("d", "zorel_read_skill", "ok", 10); step("d", "mcp__zorel__thing", "ok", 10); step("d", "github__list_issues", "ok", 10, "read")
  turn("e", "c1", "running", 0, 1000); step("e", "github__list_issues", "ok", 10)
  turn("old", "c1", "completed", 90, 1000); step("old", "github__list_issues", "ok", 10)

  const r = analyzeRoundtrips(db, 30, NOW)
  expect(r.turns).toBe(4) // finished, in the window
  expect(r.mcpTurns).toBe(3) // the engine's mcp__ names, our own tools and non-"tool" steps are not connector calls
  expect(r.chain).toEqual({ one: 1, two: 1, threePlus: 1 })
  expect(r.modelCallsPerMcpTurn).toBe(2.5) // a: 3, b: 2; c's engine only estimated its requests
  expect(r.unreported).toBe(1)
  expect(r.repeatShare).toBeCloseTo(2 / 6) // b's list_issues, c's second x__a
  expect(r.medianToolsPerChat).toBe(2)
  expect(r.mcpTimeShare).toBeCloseTo(6500 / 20_000)
  expect(r.worst.map((w) => [w.tool, w.failed, w.calls]).sort()).toEqual([["x__a", 1, 2], ["x__b", 1, 1]])
  expect(formatRoundtrips(r)).toContain("3 or more → 1")
})

test("an empty database reports nothing rather than failing", () => {
  const { db } = fixture()
  const r = analyzeRoundtrips(db, 30, NOW)
  expect([r.turns, r.mcpTurns, r.repeatShare, r.modelCallsPerMcpTurn, r.medianToolsPerChat, r.mcpTimeShare, r.worst]).toEqual([0, 0, null, null, null, null, []])
  expect(formatRoundtrips(r)).toContain("n/a")
})

test("spans tell how a search and a call ended, never what was searched for", () => {
  expect(findAttributes([{ name: "github__create_issue" }, { name: "github__list_issues" }])).toEqual({ results: 2, empty: false, top: "github__create_issue" })
  expect(findAttributes([])).toEqual({ results: 0, empty: true, top: "" })
  expect(useOutcome(textResult("done"))).toBe("ok")
  expect(useOutcome(textResult(DECLINED, true))).toBe("refused")
  expect(useOutcome(textResult("boom", true))).toBe("error")
})

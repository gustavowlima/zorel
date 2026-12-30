import { expect, test } from "vitest"
import { foldRepeats, timelineOf } from "./today"

const run = (routineId: string, at: number, summary = "", state = "done" as const) => ({ routineId, createdAt: at, startedAt: at, endedAt: at + 1, state, summary })

test("today's timeline: one line per routine that ran, its failures counted, then what is still to come", () => {
  const week = {
    runs: [run("r1", 10, "The run failed: x"), run("r1", 20, "The run failed: x"), run("old", 15), run("r2", -5)],
    planned: [{ routineId: "r2", at: 80 }, { routineId: "r2", at: 90 }, { routineId: "r2", at: 200 }]
  }
  const routines = [{ id: "r1", name: "Site", agentId: "a1" }, { id: "r2", name: "Sales", agentId: "a2" }]
  const items = [{ id: "m1", kind: "meeting", title: "Call", start: 50 }, { id: "x", kind: "routine", title: "Sales", start: 80 }, { id: "d", kind: "meeting", title: "All day", start: 1, dateRange: {} }]
  expect(timelineOf(week, routines, items, 0, 100).map((m) => [m.title, m.at, m.state, m.failures])).toEqual([
    ["Site", 20, "failed", 2],
    ["Call", 50, "next", undefined],
    ["Sales", 80, "next", undefined]
  ])
})

test("the same failure of a routine is one group, its latest run first to open", () => {
  const told = foldRepeats([run("r1", 1, "The run failed: a"), run("r2", 2, "found it"), run("r1", 3, "The run failed: b")])
  expect(told.map((g) => [g.run.createdAt, g.runs.length])).toEqual([[3, 2], [2, 1]])
})

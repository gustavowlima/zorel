import { describe, expect, test } from "bun:test"
import { applyOps } from "./ops.ts"
import { counter, ids, sample } from "./test-helpers.ts"
import { findField, visibleRecords, viewFields } from "./view.ts"
import type { View } from "./types.ts"
import type { Condition } from "./types.ts"

const rows = [
  { Title: "alpha", Status: "Done", Date: "2026-03-01" },
  { Title: "Beta", Status: "To do", Date: "2026-01-01" },
  { Title: "gamma", Status: "Done", Date: "2026-02-01" },
  { Title: "delta", Status: "In progress" },
  { Title: "epsilon" }
]
const t = (() => {
  const base = applyOps(sample(), [{ op: "addField", name: "Qty", type: "number" }, { op: "addField", name: "Ok", type: "checkbox" }], { idGen: counter("q") }).table
  return applyOps(base, rows.map((cells, i) => ({ op: "addRecord" as const, id: `r${i + 1}`, cells: { ...cells, Qty: i * 10, Ok: i % 2 === 0 } })), { idGen: counter("w") }).table
})()
const f = ids(t)
const view = (filter: View["filter"] = [], sort: View["sort"] = []) => ({ filter, sort })
const names = (filter: Condition[], sort: View["sort"] = []) => visibleRecords(t, view(filter.map((c) => ({ ...c, field: findField(t, c.field)!.id, value: c.field === "Status" && typeof c.value === "string" ? t.fields[1]!.options!.find((o) => o.label === c.value)!.id : c.value }) as Condition), sort)).map((r) => r.id)

describe("visibleRecords", () => {
  test("no conditions shows everything in creation order", () => expect(names([])).toEqual(["r1", "r2", "r3", "r4", "r5"]))
  test("text: is / isNot / contains ignore case", () => {
    expect(names([{ field: "Title", op: "is", value: "BETA" }])).toEqual(["r2"])
    expect(names([{ field: "Title", op: "isNot", value: "beta" }])).toEqual(["r1", "r3", "r4", "r5"])
    expect(names([{ field: "Title", op: "contains", value: "ta" }])).toEqual(["r2", "r4"])
  })
  test("select: is, isNot (an empty cell is 'not' it), empty, notEmpty", () => {
    expect(names([{ field: "Status", op: "is", value: "Done" }])).toEqual(["r1", "r3"])
    expect(names([{ field: "Status", op: "isNot", value: "Done" }])).toEqual(["r2", "r4", "r5"])
    expect(names([{ field: "Status", op: "empty" }])).toEqual(["r5"])
    expect(names([{ field: "Status", op: "notEmpty" }])).toEqual(["r1", "r2", "r3", "r4"])
  })
  test("number gt / lt, date before / after (empties never match them)", () => {
    expect(names([{ field: "Qty", op: "gt", value: 10 }])).toEqual(["r3", "r4", "r5"])
    expect(names([{ field: "Qty", op: "lt", value: 20 }])).toEqual(["r1", "r2"])
    expect(names([{ field: "Date", op: "before", value: "2026-02-15" }])).toEqual(["r2", "r3"])
    expect(names([{ field: "Date", op: "after", value: "2026-02-15" }])).toEqual(["r1"])
  })
  test("checkbox: is true / is false (an unchecked box is empty)", () => {
    expect(names([{ field: "Ok", op: "is", value: true }])).toEqual(["r1", "r3", "r5"])
    expect(names([{ field: "Ok", op: "is", value: false }])).toEqual(["r2", "r4"])
    expect(names([{ field: "Ok", op: "empty" }])).toEqual(["r2", "r4"])
  })
  test("conditions are ANDed", () => expect(names([{ field: "Status", op: "is", value: "Done" }, { field: "Qty", op: "gt", value: 5 }])).toEqual(["r3"]))
  test("sort: dates ascending put empties last; descending keeps empties last too", () => {
    expect(names([], [{ field: f.date, dir: "asc" }])).toEqual(["r2", "r3", "r1", "r4", "r5"])
    expect(names([], [{ field: f.date, dir: "desc" }])).toEqual(["r1", "r3", "r2", "r4", "r5"])
  })
  test("sort by select follows the option order; multi-key breaks ties; ties keep creation order", () => {
    expect(names([], [{ field: f.status, dir: "asc" }])).toEqual(["r2", "r4", "r1", "r3", "r5"])
    expect(names([], [{ field: f.status, dir: "asc" }, { field: t.fields[3]!.id, dir: "desc" }])).toEqual(["r2", "r4", "r3", "r1", "r5"])
  })
  test("a condition on a gone field filters nothing", () => expect(visibleRecords(t, view([{ field: "gone", op: "is", value: "x" }])).length).toBe(5))
})

describe("viewFields", () => {
  test("order first, hidden left out, the rest in field order", () => {
    expect(viewFields(t, { hidden: [f.status], order: [f.date, "gone"] }).map((x) => x.name)).toEqual(["Date", "Title", "Qty", "Ok"])
  })
})

// The work a big sheet asks for, counted (the times are in engine.perf.test.ts): a list is not walked again for each cell.
import { expect, spyOn, test } from "bun:test"
import { Engine } from "./formula/engine"
import { diffWorkbooks } from "./outline"
import { toSnapshot } from "./snapshot"
import { seqIds } from "./test-helpers"
import type { Workbook } from "./types"
import { cellKey } from "./types"
import { createWorkbook, positionOf, toCanonical, toDisplay } from "./workbook"

const ROWS = 200
const filled = (v: number) => {
  const wb = createWorkbook({ rows: ROWS, cols: 3, idGen: seqIds() })
  const tab = wb.tabs[wb.tabOrder[0]!]!
  for (const r of tab.rows) for (const c of tab.cols) tab.cells[cellKey(r, c)] = { v, s: "b" }
  return { wb, tab }
}
/** How many times the row list is searched from its start while `work` runs. */
const walks = (wb: Workbook, work: () => unknown) => {
  const spy = spyOn(wb.tabs[wb.tabOrder[0]!]!.rows, "indexOf")
  work()
  return spy.mock.calls.length
}

test("a snapshot, a diff and formulas as text look the rows up once, not once per cell", () => {
  const a = filled(1)
  expect(walks(a.wb, () => expect(Object.keys(toSnapshot(a.wb).tabs[0]!.styles!)).toHaveLength(ROWS * 3))).toBeLessThan(5)
  const b = filled(2)
  expect(walks(b.wb, () => expect(diffWorkbooks(a.wb, b.wb).changes).toHaveLength(ROWS * 3))).toBeLessThan(5)
  const c = filled(3)
  const ctx = { wb: c.wb, tabId: c.tab.id, locale: "en" as const }
  const formulas = c.tab.rows.map((_, i) => toCanonical(`=A${i + 1}`, ctx))
  expect(walks(c.wb, () => expect(formulas.map((f) => toDisplay(f, ctx))[ROWS - 1]).toBe(`A${ROWS}`))).toBeLessThan(5)
})

test("a position follows rows that were added, moved or removed", () => {
  const ids = ["a", "b", "c"]
  expect(positionOf(ids, "c")).toBe(2)
  ids.splice(0, 0, "new")
  expect([positionOf(ids, "new"), positionOf(ids, "c")]).toEqual([0, 3])
  ids.splice(1, 1)
  expect([positionOf(ids, "a"), positionOf(ids, "c")]).toEqual([-1, 2])
})

test("SUMIF lays its ranges out once, not once per matching row", () => {
  const { wb, tab } = filled(1)
  const [row, col] = [tab.rows[0]!, tab.cols[2]!]
  tab.cells[cellKey(row, col)] = { f: toCanonical(`=SUMIF(A1:A${ROWS},1,B1:B${ROWS})`, { wb, tabId: tab.id, locale: "en" }) }
  const flat = spyOn(Array.prototype, "flat")
  try {
    expect(new Engine(wb).value(tab.id, row, col)).toBe(ROWS)
    expect(flat.mock.calls.length).toBeLessThan(5)
  } finally {
    flat.mockRestore()
  }
})

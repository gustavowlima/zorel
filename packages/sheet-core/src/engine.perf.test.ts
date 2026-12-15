// Timing budgets: wall-clock ceilings, not part of the default `bun run test`. Run them on an idle machine with `bun run test:perf`.
import { expect, test } from "bun:test"
import { Engine } from "./formula/engine.ts"
import { NOW, seqIds } from "./test-helpers.ts"
import { cellKey } from "./types.ts"
import { createWorkbook, toCanonical } from "./workbook.ts"

test("1,000 rows compute and recompute inside the budget", () => {
  const wb = createWorkbook({ rows: 1000, cols: 5, idGen: seqIds() })
  const ctx = { wb, tabId: wb.tabOrder[0]!, locale: "en" as const }
  const tab = wb.tabs[wb.tabOrder[0]!]!
  const [a, b, c] = [tab.cols[0]!, tab.cols[1]!, tab.cols[2]!]
  for (let r = 0; r < 1000; r++) {
    const id = tab.rows[r]!
    tab.cells[cellKey(id, a)] = { v: r + 1 }
    tab.cells[cellKey(id, b)] = { f: toCanonical(`=A${r + 1}*2`, ctx) }
    tab.cells[cellKey(id, c)] = { f: toCanonical(r === 0 ? "=B1" : `=C${r}+B${r + 1}`, ctx) }
  }
  tab.cells[cellKey(tab.rows[0]!, tab.cols[3]!)] = { f: toCanonical("=SUM(C1:C1000)+SUMIF(A1:A1000,\">500\",B1:B1000)", ctx) }
  const e = new Engine(wb, { now: NOW })
  let t = performance.now()
  for (let r = 0; r < 1000; r++) e.value(tab.id, tab.rows[r]!, c)
  e.value(tab.id, tab.rows[0]!, tab.cols[3]!)
  const first = performance.now() - t
  tab.cells[cellKey(tab.rows[0]!, a)] = { v: 100 }
  e.touch(tab.id, tab.rows[0]!, a)
  t = performance.now()
  for (let r = 0; r < 1000; r++) e.value(tab.id, tab.rows[r]!, c)
  e.value(tab.id, tab.rows[0]!, tab.cols[3]!)
  const again = performance.now() - t
  console.info(`perf sheet-core 3,000 formulas: first ${first.toFixed(2)} ms, recompute ${again.toFixed(2)} ms (ceiling 500 each)`)
  expect(first).toBeLessThan(500)
  expect(again).toBeLessThan(500)
})

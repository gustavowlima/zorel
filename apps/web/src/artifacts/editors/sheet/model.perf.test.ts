// Timing budgets: wall-clock ceilings, not part of the default `bunx vitest run`. Run them on an idle machine with `bun run test:perf`.
import { createWorkbook } from "@zorel/sheet-core"
import { expect, test } from "vitest"
import * as Y from "yjs"
import { writeWorkbook } from "./live-doc"
import { SheetModel } from "./model"

test("2,000 x 100: opening, one edit and drawing a window stay inside a budget", () => {
  const doc = new Y.Doc()
  const wb = createWorkbook({ rows: 2000, cols: 100 })
  const tab = wb.tabs[wb.tabOrder[0]!]!
  for (let r = 0; r < 2000; r++) for (let c = 0; c < 100; c++) tab.cells[`${tab.rows[r]}:${tab.cols[c]}`] = c === 5 && r > 0 ? { f: `A${r}+1` } : { v: r * c }
  const written = performance.now()
  writeWorkbook(doc, wb)
  const opened = performance.now()
  const model = new SheetModel(doc, () => "en")
  const loaded = performance.now()
  const t = model.tabOrFirst(null)
  for (let pass = 0; pass < 20; pass++) for (let r = 900; r < 945; r++) for (let c = 0; c < 18; c++) model.view(t, r, c)
  const drawn = performance.now()
  model.setText(t, 0, 0, "7")
  const edited = performance.now()
  console.info(`perf sheet 2000x100 (200k cells): write doc ${(opened - written).toFixed(0)} ms, load model ${(loaded - opened).toFixed(0)} ms (ceiling 4000), one 45x18 window ${((drawn - loaded) / 20).toFixed(2)} ms (ceiling 16), one edit ${(edited - drawn).toFixed(1)} ms (ceiling 100)`)
  expect(loaded - opened).toBeLessThan(4000)
  expect((drawn - loaded) / 20).toBeLessThan(16) // one window well inside a 60 fps frame
  expect(edited - drawn).toBeLessThan(100)
})

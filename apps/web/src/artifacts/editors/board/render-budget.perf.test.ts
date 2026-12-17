// Timing budgets: wall-clock ceilings, not part of the default `bunx vitest run`. Run them on an idle machine with `bun run test:perf`.
// Frame cost of the scene drawing with a recording 2D context (no pixels): CPU-side culling, text wrapping and draw calls.
// The real frame time comes from the app on the three WebViews; these budgets catch a regression of an order of magnitude.
import { SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawScene } from "./draw"
import { ctx, mixed, synthetic } from "./render-fixtures"
import { resolvePalette } from "./palette"
import { createRouter } from "./routes"
import { visibleRect } from "./viewport"

// Budgets from the spec (7.2, tightened): 12 ms at 1,000 and 40 ms at 5,000 elements.
const FRAME_BUDGET_MS = { 1000: 12, 5000: 40 }
const palette = resolvePalette(document.documentElement)

for (const [kind, build] of [["notes", synthetic], ["mixed styles and connectors", mixed]] as const) for (const n of [1000, 5000] as const) {
  test(`${n} ${kind}: a viewport frame stays inside its budget`, () => {
    const board = build(n)
    const index = new SpatialIndex(board)
    const v = { zoom: 0.6, panX: -200, panY: -100 }
    const size = { w: 1400, h: 900 }
    const ids = index.query(visibleRect(v, size.w, size.h))
    const router = createRouter()
    const run = () => drawScene(ctx(), board, ids, v, size, 2, palette, undefined, router)
    for (let i = 0; i < 3; i++) run() // warm: wrap cache, route cache, JIT
    const times = Array.from({ length: 7 }, () => { const t0 = performance.now(); run(); return performance.now() - t0 }).sort((a, b) => a - b)
    const per = times[3]! // the median: one slow run does not fail the guard
    console.info(`perf board-render ${n} ${kind}: ${per.toFixed(2)} ms per frame (ceiling ${FRAME_BUDGET_MS[n]})`)
    expect(per).toBeLessThan(FRAME_BUDGET_MS[n])
  })
}

test("zoomed far out every element is in view and a warm frame still fits the budget", () => {
  const board = mixed(5000)
  const index = new SpatialIndex(board)
  const v = { zoom: 0.08, panX: 0, panY: 0 }
  const size = { w: 1400, h: 900 }
  const ids = index.query(visibleRect(v, size.w, size.h))
  const router = createRouter()
  const run = () => { const t0 = performance.now(); drawScene(ctx(), board, ids, v, size, 2, palette, undefined, router); return performance.now() - t0 }
  for (let i = 0; i < 3; i++) run() // warm: the first frame routes every connector, later ones come from the route cache, plus JIT
  const ms = Array.from({ length: 7 }, run).sort((a, b) => a - b)[3]!
  console.info(`perf board-render 5000 elements, all in view: ${ms.toFixed(2)} ms warm (ceiling 60)`)
  expect(ms).toBeLessThan(60)
})

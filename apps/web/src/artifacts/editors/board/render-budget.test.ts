// Frame cost of the scene drawing with a recording 2D context (no pixels): what the code spends per frame on culling,
// text wrapping and issuing draw calls. It is a CPU-side number, not a measured frame time on a GPU; the real numbers
// come from the app on the three WebViews. The budgets are generous: they catch a regression of an order of magnitude.
import { type Board, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawScene } from "./draw"
import { resolvePalette } from "./palette"
import { visibleRect } from "./viewport"

const ctx = (): CanvasRenderingContext2D => {
  const noop = () => {}
  const state: Record<string, unknown> = { measureText: (t: string) => ({ width: t.length * 7 }) }
  return new Proxy(state, { get: (t, k: string) => (k in t ? t[k] : noop), set: (t, k: string, v) => ((t[k] = v), true) }) as unknown as CanvasRenderingContext2D
}

const synthetic = (n: number): Board => {
  let i = 0
  const next = () => `e${++i}`
  const cols = Math.ceil(Math.sqrt(n))
  const elements = Array.from({ length: n }, (_, k) => ({
    id: next(), type: (k % 5 === 0 ? "rect" : "note") as "rect" | "note", x: (k % cols) * 190, y: Math.floor(k / cols) * 150, w: 160, h: 120,
    rotation: 0, frameId: null, style: { color: "yellow" }, text: `Sticky number ${k} with a few words to wrap`
  }))
  return { background: "default", elements }
}

const FRAME_BUDGET_MS = { 1000: 50, 5000: 120 }
const palette = resolvePalette(document.documentElement)

for (const n of [1000, 5000] as const) {
  test(`${n} elements: a viewport frame costs little and draws only what is in view`, () => {
    const board = synthetic(n)
    const index = new SpatialIndex(board)
    const v = { zoom: 0.6, panX: -200, panY: -100 }
    const size = { w: 1400, h: 900 }
    const ids = index.query(visibleRect(v, size.w, size.h))
    const run = () => drawScene(ctx(), board, ids, v, size, 2, palette)
    run() // warm: wrap cache
    const t0 = performance.now()
    for (let i = 0; i < 5; i++) run()
    const per = (performance.now() - t0) / 5
    console.info(`board-render ${n} elements: ${ids.length} in view, ${per.toFixed(2)} ms per frame (recording context)`)
    expect(ids.length).toBeLessThan(n)
    expect(per).toBeLessThan(FRAME_BUDGET_MS[n])
  })
}

test("zoomed far out every element is in view and the frame still fits the budget", () => {
  const board = synthetic(5000)
  const index = new SpatialIndex(board)
  const v = { zoom: 0.08, panX: 0, panY: 0 }
  const size = { w: 1400, h: 900 }
  const ids = index.query(visibleRect(v, size.w, size.h))
  const t0 = performance.now()
  drawScene(ctx(), board, ids, v, size, 2, palette)
  const ms = performance.now() - t0
  console.info(`board-render 5000 elements, all in view (text as bars): ${ms.toFixed(2)} ms`)
  expect(ms).toBeLessThan(200)
})

test("an image draws its bitmap when loaded, a placeholder while loading, and a mark when it failed", () => {
  const calls: string[] = []
  const rec = new Proxy({ measureText: (t: string) => ({ width: t.length * 7 }) } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void calls.push(`${k}${k === "fillText" ? `:${a[0]}` : ""}`)),
    set: (t, k: string, v) => ((t[k] = v), true)
  }) as unknown as CanvasRenderingContext2D
  const board: Board = { background: "default", elements: [{ id: "i", type: "image", x: 0, y: 0, w: 200, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text: "", artifactId: "art" }] }
  const draw = (images: Parameters<typeof drawScene>[7]) => { calls.length = 0; drawScene(rec, board, ["i"], { zoom: 1, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, palette, images) }
  draw({ bitmap: () => ({}) as ImageBitmap, failed: () => false })
  expect(calls).toContain("drawImage")
  draw({ bitmap: () => null, failed: () => false })
  expect(calls).not.toContain("drawImage")
  expect(calls).toContain("fillText:…")
  draw({ bitmap: () => null, failed: () => true })
  expect(calls).toContain("fillText:×")
  draw(undefined) // no store at all: still a placeholder, never a throw
  expect(calls).not.toContain("drawImage")
})

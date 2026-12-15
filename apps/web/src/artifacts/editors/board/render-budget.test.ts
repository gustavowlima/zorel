// Frame cost of the scene drawing with a recording 2D context (no pixels): what the code spends per frame on culling,
// text wrapping and issuing draw calls. It is a CPU-side number, not a measured frame time on a GPU; the real numbers
// come from the app on the three WebViews. The budgets are generous: they catch a regression of an order of magnitude.
import { type Board, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawOverlay, drawScene, GHOST_ALPHA } from "./draw"
import { emptyOverlay } from "./renderer"
import { createRouter } from "./routes"
import { resolvePalette } from "./palette"
import { visibleRect } from "./viewport"

const ctx = (): CanvasRenderingContext2D => {
  const noop = () => {}
  const state: Record<string, unknown> = { measureText: (t: string) => ({ width: t.length * 7 }) }
  return new Proxy(state, { get: (t, k: string) => (k in t ? t[k] : noop), set: (t, k: string, v) => { t[k] = v; return true } }) as unknown as CanvasRenderingContext2D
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

/** A mixed board: 70 % boxes (notes, every shape kind, dashed and subtle styles, long text), 30 % elbow connectors with heads and labels between grid neighbours. */
const mixed = (n: number): Board => {
  const kinds = ["rect", "ellipse", "diamond", "triangle", "hexagon", "pentagon", "parallelogram", "cylinder", "document", "chevron", "speech", "triangle-down"] as const
  const boxes = Math.round(n * 0.7)
  const cols = Math.ceil(Math.sqrt(boxes))
  const els: Board["elements"] = Array.from({ length: boxes }, (_, k) => {
    const base = { id: `b${k}`, x: (k % cols) * 230, y: Math.floor(k / cols) * 170, w: 160, h: 110, rotation: 0, frameId: null, text: `Step ${k} with a longer label that wraps over lines` }
    if (k % 3 === 0) return { ...base, type: "note" as const, style: { color: ["yellow", "pink", "teal", "#7c3aed"][k % 4]!, weight: k % 6 === 0 ? "bold" as const : "medium" as const } }
    const style = { color: ["blue", "green", "orange", "purple", "gray"][k % 5]!, ...(k % 4 === 1 ? { strokeStyle: "dashed" as const, fill: "subtle" as const } : {}), ...(k % 5 === 2 ? { fontSize: "l" as const } : {}) }
    return { ...base, type: "rect" as const, shape: kinds[k % kinds.length]!, style }
  })
  for (let k = 0; els.length < n && k < boxes - 1; k++) {
    const to = k % cols === cols - 1 ? Math.min(boxes - 1, k + cols) : k + 1
    els.push({ id: `a${k}`, type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: k % 7 === 0 ? "red" : "default", ...(k % 5 === 0 ? { strokeStyle: "dashed" as const } : {}) }, text: k % 4 === 0 ? "label" : "", from: { shape: `b${k}`, side: "auto" }, to: { shape: `b${to}`, side: "auto" }, route: k % 3 === 0 ? "curved" : "elbow", endHead: "arrow" })
  }
  return { background: "default", elements: els }
}

// Budgets from the spec (7.2, tightened): 12 ms at 1,000 and 40 ms at 5,000 elements, CPU side with a recording context and
// headroom for a loaded CI machine (a frame measures about 1.5 ms here). The real frame time (target 16.7 ms) is measured in
// the browser; see .agent/memory/artifacts.md.
const FRAME_BUDGET_MS = { 1000: 12, 5000: 40 }
const palette = resolvePalette(document.documentElement)

for (const [kind, build] of [["notes", synthetic], ["mixed styles and connectors", mixed]] as const) for (const n of [1000, 5000] as const) {
  test(`${n} ${kind}: a viewport frame costs little and draws only what is in view`, () => {
    const board = build(n)
    const index = new SpatialIndex(board)
    const v = { zoom: 0.6, panX: -200, panY: -100 }
    const size = { w: 1400, h: 900 }
    const ids = index.query(visibleRect(v, size.w, size.h))
    const router = createRouter()
    const run = () => drawScene(ctx(), board, ids, v, size, 2, palette, undefined, router)
    for (let i = 0; i < 3; i++) run() // warm: wrap cache, route cache, JIT
    const times = Array.from({ length: 7 }, () => { const t0 = performance.now(); run(); return performance.now() - t0 }).sort((a, b) => a - b)
    const per = times[3]! // the median: one slow run (a loaded machine) does not fail the guard
    console.info(`board-render ${n} ${kind}: ${ids.length} in view, ${per.toFixed(2)} ms per frame (recording context)`)
    expect(ids.length).toBeLessThan(n)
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
  // Median of 7: a loaded machine slows a few runs (one hit 62 ms against the 60 ms budget with a median of 3), but
  // an order-of-magnitude regression slows all of them, so the median still catches it.
  const ms = Array.from({ length: 7 }, run).sort((a, b) => a - b)[3]!
  console.info(`board-render 5000 elements, all in view (text as bars): ${ms.toFixed(2)} ms warm`)
  expect(ms).toBeLessThan(60)
})

test("an image draws its bitmap when loaded, a placeholder while loading, and a mark when it failed", () => {
  const calls: string[] = []
  const rec = new Proxy({ measureText: (t: string) => ({ width: t.length * 7 }) } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void calls.push(`${k}${k === "fillText" ? `:${a[0]}` : ""}`)),
    set: (t, k: string, v) => { t[k] = v; return true }
  }) as unknown as CanvasRenderingContext2D
  const board: Board = { background: "default", elements: [{ id: "i", type: "image", x: 0, y: 0, w: 200, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text: "", artifactId: "art" }] }
  const draw = (images: Parameters<typeof drawScene>[7]) => { calls.length = 0; drawScene(rec, board, ["i"], { zoom: 1, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, palette, images) }
  draw({ bitmap: () => ({}) as ImageBitmap, failed: () => false })
  expect(calls).toContain("drawImage")
  draw({ bitmap: () => null, failed: () => false })
  expect(calls).not.toContain("drawImage")
  expect(calls).toContain("fillText:…")
  draw({ bitmap: () => null, failed: () => true })
  expect(calls).toContain("arc") // the sun of the muted picture glyph, no error text
  expect(calls.filter((c) => c.startsWith("fillText"))).toEqual([])
  draw(undefined) // no store at all: still a placeholder, never a throw
  expect(calls).not.toContain("drawImage")
})

test.each(["placement", "ghost"] as const)("the %s preview is drawn by the real drawer at the one shared preview alpha with no selection chrome", (which) => {
  const log: string[] = []
  const rec = new Proxy({ measureText: (t: string) => ({ width: t.length * 7 }) } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void log.push(k === "bezierCurveTo" || k === "moveTo" ? k : k)),
    set: (t, k: string, v) => { if (k === "globalAlpha") log.push(`alpha:${v}`); t[k] = v; return true }
  }) as unknown as CanvasRenderingContext2D
  const el = { id: "ghost", type: "rect" as const, shape: "hexagon" as const, x: 0, y: 0, w: 160, h: 100, rotation: 0, frameId: null, style: { color: "blue" }, text: "" }
  const o = { ...emptyOverlay(), [which]: el }
  drawOverlay(rec, { background: "default", elements: [] }, o, { zoom: 1, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, palette)
  expect(log).toContain(`alpha:${GHOST_ALPHA}`)
  expect(log.filter((c) => c === "lineTo").length).toBeGreaterThanOrEqual(5) // the hexagon path from the shape table
  expect(log).toContain("fill")
  expect(log).not.toContain("arc") // no handles, no "+" buttons
  expect(log.at(-1)).toBe("alpha:1")
  drawOverlay(rec, { background: "default", elements: [] }, emptyOverlay(), { zoom: 1, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, palette)
})

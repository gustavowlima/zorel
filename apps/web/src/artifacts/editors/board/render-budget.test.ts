// Scene drawing with a recording 2D context (no pixels): what a frame draws, images, previews and guides. The frame-time
// budgets live in render-budget.perf.test.ts.
import { type Board, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawOverlay, drawScene, GHOST_ALPHA } from "./draw"
import { emptyOverlay } from "./renderer"
import { createRouter } from "./routes"
import { resolvePalette } from "./palette"
import { visibleRect } from "./viewport"
import { ctx, mixed, synthetic } from "./render-fixtures"

const palette = resolvePalette(document.documentElement)

for (const [kind, build] of [["notes", synthetic], ["mixed styles and connectors", mixed]] as const) for (const n of [1000, 5000] as const) {
  test(`${n} ${kind}: a viewport frame draws only what is in view`, () => {
    const board = build(n)
    const index = new SpatialIndex(board)
    const v = { zoom: 0.6, panX: -200, panY: -100 }
    const size = { w: 1400, h: 900 }
    const ids = index.query(visibleRect(v, size.w, size.h))
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.length).toBeLessThan(n)
    drawScene(ctx(), board, ids, v, size, 2, palette, undefined, createRouter()) // must not throw
  })
}

test("zoomed far out every element is in view", () => {
  const board = mixed(5000)
  const v = { zoom: 0.08, panX: 0, panY: 0 }
  const ids = new SpatialIndex(board).query(visibleRect(v, 1400, 900))
  expect(ids.length).toBe(board.elements.length)
  drawScene(ctx(), board, ids, v, { w: 1400, h: 900 }, 2, palette, undefined, createRouter()) // must not throw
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

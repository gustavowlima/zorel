// Smart guides in a drag: the controller and the select tool against a real Yjs doc (snap, guides, drop, Alt), the target
// query (viewport cull, exclusions, strips) and the guides on the overlay with a recording 2D context.
import { type Board, type BoardElement, SpatialIndex } from "@zorel/board-core"
import { beforeEach, expect, test } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController } from "./controller"
import { drawOverlay } from "./draw"
import { resolvePalette } from "./palette"
import { emptyOverlay, type Renderer } from "./renderer"
import { readBoard, writeBoard } from "./scene-sync"
import { draggedHandle, SNAP_PX, targetsNear } from "./snap-session"
import { TOOLS } from "./tools"

const el = (id: string, x: number, y: number, w = 100, h = 60, extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id, type: "rect", x, y, w, h, rotation: 0, frameId: null, style: { color: "blue" }, text: "", ...extra }) as BoardElement
const boardOf = (...elements: BoardElement[]): Board => ({ background: "default", elements })

let doc: Y.Doc
beforeEach(() => { doc = new Y.Doc() })
const open = (board: Board) => {
  writeBoard(doc, { background: "default", elements: [] }, board, "load")
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => new Map(), onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  const overlays: { guides: unknown[] }[] = []
  const renderer = { mount() {}, setScene() {}, setViewport() {}, setOverlay: (o: { guides?: unknown[] }) => overlays.push({ guides: [...(o.guides ?? [])] }), refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} } as unknown as Renderer
  const c = new BoardController({ room, readOnly: false, host, renderer, onUi() {}, onSelection() {} })
  return { c, overlays }
}
const grab = (c: BoardController, at: { x: number; y: number }) => TOOLS.select.down(c, at, { shiftKey: false, screen: at })!

test("dragging near an aligned neighbour snaps to it and sets the guides; the drop clears them", () => {
  const { c, overlays } = open(boardOf(el("a", 0, 0), el("b", 300, 200)))
  const s = grab(c, { x: 350, y: 230 }) // b
  s.move({ x: 350 - 297, y: 230 - 138 }, { x: 0, y: 0 }) // b would land at x 3, y 62: the left edge snaps to a.x, the top to a's bottom
  expect(c.guides.length).toBeGreaterThan(0)
  expect(c.shown.elements.find((e) => e.id === "b")).toMatchObject({ x: 0, y: 60 })
  expect(overlays.at(-1)!.guides.length).toBeGreaterThan(0)
  s.up({ x: 53, y: 92 }, { x: 0, y: 0 })
  expect(c.guides).toEqual([])
  expect(overlays.at(-1)!.guides).toEqual([])
  expect(readBoard(doc).elements.find((e) => e.id === "b")).toMatchObject({ x: 0, y: 60 })
})

test("Alt (or Mod) held: no snap and no guides", () => {
  const { c } = open(boardOf(el("a", 0, 0), el("b", 300, 200)))
  c.noSnap = true
  const s = grab(c, { x: 350, y: 230 })
  s.move({ x: 53, y: 92 }, { x: 0, y: 0 })
  expect(c.shown.elements.find((e) => e.id === "b")).toMatchObject({ x: 3, y: 62 })
  expect(c.guides).toEqual([])
  s.up({ x: 53, y: 92 }, { x: 0, y: 0 })
})

test("the threshold is in screen pixels: zoomed in, the same board distance no longer snaps", () => {
  const { c } = open(boardOf(el("a", 0, 0), el("b", 300, 200)))
  c.zoomBy(4, { x: 0, y: 0 })
  const at = { x: 350, y: 230 }
  const s = grab(c, at)
  s.move({ x: 53, y: 92 }, { x: 0, y: 0 }) // 3 board px = 12 screen px: out of reach
  expect(c.shown.elements.find((e) => e.id === "b")!.x).toBeCloseTo(3, 5)
  s.up(at, { x: 0, y: 0 })
})

test("a resize snaps the dragged corner to a neighbour's edge", () => {
  const { c } = open(boardOf(el("a", 400, 0, 100, 60), el("b", 300, 200)))
  c.select(["b"])
  const s = TOOLS.select.down(c, { x: 400, y: 260 }, { shiftKey: false, screen: { x: 400, y: 260 } })! // the se handle
  s.move({ x: 503, y: 330 }, { x: 0, y: 0 }) // right edge 503 -> a's right edge 500
  expect(c.shown.elements.find((e) => e.id === "b")).toMatchObject({ x: 300, w: 200 })
  expect(c.guides.length).toBeGreaterThan(0)
  s.up({ x: 503, y: 330 }, { x: 0, y: 0 })
  expect(c.guides).toEqual([])
})

test("targets: strips only, outside the view and the moving ones left out, locked kept, arrows never", () => {
  const board = boardOf(el("m", 0, 0), el("near", 2, 400), el("far", 900, 900), el("off", 5000, 5000), el("lock", 0, 700, 100, 60, { locked: "all" }), el("kid", 0, 300, 10, 10, { frameId: "m" }),
    { ...el("arrow", 0, 0, 0, 0), type: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 100 } } as unknown as BoardElement)
  const env = { board, index: new SpatialIndex(board), zoom: 1, view: { x: 0, y: 0, w: 1000, h: 1000 } }
  const got = targetsNear(env, { x: 0, y: 0, w: 100, h: 60 }, new Set(["m"]), SNAP_PX)
  const ids = got.map((r) => `${r.x},${r.y}`).sort()
  expect(ids).toEqual(["0,700", "2,400"]) // near and lock share m's column; far is outside both strips; off is outside the view; kid moves with its frame
})

test("which handle the pointer really drags, also after it crosses the fixed corner", () => {
  const box = { x: 100, y: 100, w: 100, h: 50 }
  expect(draggedHandle(box, "se", { x: 250, y: 200 })).toBe("se")
  expect(draggedHandle(box, "se", { x: 50, y: 200 })).toBe("sw")
  expect(draggedHandle(box, "nw", { x: 250, y: 20 })).toBe("ne")
  expect(draggedHandle(box, "e", { x: 250, y: 20 })).toBe("e")
})

test("the overlay draws a guide as constant-weight lines with end marks (recording context)", () => {
  const log: string[] = []
  const rec = new Proxy({ measureText: (t: string) => ({ width: t.length * 7 }) } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void log.push(`${k}(${a.map((x) => (typeof x === "number" ? Math.round(x * 100) / 100 : x)).join(",")})`)),
    set: (t, k: string, v) => { log.push(`${k}=${v}`); t[k] = v; return true }
  }) as unknown as CanvasRenderingContext2D
  const host = document.createElement("div")
  const p = resolvePalette(host)
  const o = { ...emptyOverlay(), guides: [{ axis: "x" as const, at: 100, from: 0, to: 200, kind: "edge" as const }, { axis: "y" as const, at: 50, from: 10, to: 60, kind: "gap" as const }] }
  drawOverlay(rec, boardOf(), o, { zoom: 2, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, p)
  expect(log).toContain(`strokeStyle=${p.guide}`)
  expect(log).toContain("lineWidth=0.5") // 1 screen px at zoom 2
  expect(log.some((l) => l.startsWith("lineTo(100.25,200"))).toBe(true) // the vertical line, centred on its screen pixel
  expect(log.filter((l) => l.startsWith("lineTo")).length).toBe(8) // edge line + two crosses (2 each), gap line + two bars
  expect(log.filter((l) => l === "stroke()").length).toBe(1) // one batched stroke
  drawOverlay(rec, boardOf(), emptyOverlay(), { zoom: 2, panX: 0, panY: 0 }, { w: 400, h: 300 }, 1, p)
})

test("the target query on a 5k board only returns the strips, in well under a frame", () => {
  const board = boardOf(...Array.from({ length: 5000 }, (_, i) => el(`e${i}`, (i % 100) * 130, Math.floor(i / 100) * 110, 110, 80)))
  const env = { board, index: new SpatialIndex(board), zoom: 1, view: { x: 0, y: 0, w: 1400, h: 900 } }
  const t = performance.now()
  let n = 0
  for (let i = 0; i < 50; i++) n = targetsNear(env, { x: 1303 + i, y: 1003, w: 110, h: 80 }, new Set(), SNAP_PX).length
  expect((performance.now() - t) / 50).toBeLessThan(4)
  expect(n).toBeLessThan(60)
})

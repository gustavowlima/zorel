// Dragging connector ends from a "+" dot, an end handle and the Arrow tool against a real Yjs doc: loose or glued on release,
// the side highlight while dragging, one undo step per gesture, Esc, the click spawn, the pill drag, read-only.
import { type Board, type BoardElement, byId, curveMid, routeArrow } from "@zorel/board-core"
import { grabKey, pathHandles } from "./connector-handles"
import { beforeEach, expect, test } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController } from "./controller"
import type { ConnectorDrop } from "./connector-drag"
import { readBoard, writeBoard } from "./scene-sync"
import { TOOLS } from "./tools"

const el = (id: string, x: number, y: number, extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id, type: "rect", x, y, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "blue" }, text: "", ...extra }) as BoardElement
const link = (from: BoardElement["from"], to: BoardElement["to"], extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id: "a", type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from, to, route: "elbow", ...extra }) as BoardElement
const boardOf = (...elements: BoardElement[]): Board => ({ background: "default", elements })

let doc: Y.Doc
beforeEach(() => { doc = new Y.Doc() })
const open = (board: Board, readOnly = false, drops: ConnectorDrop[] = []) => {
  writeBoard(doc, { background: "default", elements: [] }, board, "load")
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => new Map(), onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  const overlays: { plus: unknown; anchor: unknown }[] = []
  const renderer = { mount() {}, setScene() {}, setViewport() {}, setOverlay: (o: { plus?: unknown; anchor?: unknown }) => overlays.push({ plus: o.plus ?? null, anchor: o.anchor ?? null }), refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} } as unknown as ConstructorParameters<typeof BoardController>[0]["renderer"]
  const c = new BoardController({ room, readOnly, host, renderer, onUi() {}, onSelection() {}, onConnectorDrop: (d) => drops.push(d) })
  c.zoomBy(1 / c.viewport.zoom) // the board fits the view on load: tests count in world pixels at zoom 1
  c.setPrefs("arrow", { route: "elbow", endHead: "arrow" })
  return { c, overlays }
}
const press = (c: BoardController, at: { x: number; y: number }) => TOOLS.select.down(c, at, { shiftKey: false, screen: at })!
const arrows = (c: BoardController) => readBoard(doc).elements.filter((e) => e.type === "arrow")
const rightDot = { x: 120, y: 30 } // 20 px right of the right side's midpoint

test("a drag from a dot ends loose over empty space: from glued to the side, to a free point, the tool's route and head", () => {
  const { c } = open(boardOf(el("s", 0, 0)))
  c.select(["s"])
  const s = press(c, rightDot)
  s.move({ x: 300, y: 200 }, { x: 0, y: 0 })
  expect(arrows(c)).toHaveLength(0)
  s.up({ x: 300, y: 200 }, { x: 0, y: 0 })
  const [a] = arrows(c)
  expect(a).toMatchObject({ from: { shape: "s", side: "right" }, to: { x: 300, y: 200 }, route: "elbow", endHead: "arrow" })
  expect([...c.selection]).toEqual([a!.id])
})

test("released over another item the end glues to its nearest side; the side is highlighted while dragging", () => {
  const { c, overlays } = open(boardOf(el("s", 0, 0), el("t", 300, 200)))
  c.select(["s"])
  const s = press(c, rightDot)
  s.move({ x: 305, y: 230 }, { x: 0, y: 0 }) // near t's left edge
  expect(overlays.at(-1)!.anchor).toMatchObject({ side: "left", box: { x: 300, y: 200 } })
  s.up({ x: 305, y: 230 }, { x: 0, y: 0 })
  expect(overlays.at(-1)!.anchor).toBeNull()
  expect(arrows(c)[0]).toMatchObject({ from: { shape: "s", side: "right" }, to: { shape: "t", side: "left" } })
})

test("a generous slop: just outside the item still glues; far away does not; Alt held leaves a free point", () => {
  const { c } = open(boardOf(el("s", 0, 0), el("t", 300, 200)))
  c.select(["s"])
  let s = press(c, rightDot)
  s.up({ x: 290, y: 230 }, { x: 0, y: 0 }) // 10 px left of t
  expect(arrows(c)[0]!.to).toMatchObject({ shape: "t" })
  c.undo()
  c.select(["s"])
  c.noSnap = true
  s = press(c, rightDot)
  s.move({ x: 350, y: 230 }, { x: 0, y: 0 })
  s.up({ x: 350, y: 230 }, { x: 0, y: 0 })
  expect(arrows(c)[0]!.to).toEqual({ x: 350, y: 230 })
})

test("one undo step per gesture, and Esc cancels without a trace", () => {
  const { c } = open(boardOf(el("s", 0, 0)))
  c.select(["s"])
  let s = press(c, rightDot)
  s.move({ x: 200, y: 100 }, { x: 0, y: 0 })
  s.move({ x: 300, y: 200 }, { x: 0, y: 0 })
  s.up({ x: 300, y: 200 }, { x: 0, y: 0 })
  c.undo()
  expect(arrows(c)).toHaveLength(0)
  c.select(["s"])
  s = press(c, rightDot)
  s.move({ x: 200, y: 100 }, { x: 0, y: 0 })
  s.cancel!()
  expect(arrows(c)).toHaveLength(0)
  expect([...c.selection]).toEqual(["s"])
})

test("a click on a dot spawns a copy at a gap, joined by an arrow glued at both ends, and selects it; one undo step", () => {
  const { c } = open(boardOf(el("s", 0, 0, { style: { color: "green" } })))
  c.select(["s"])
  const s = press(c, rightDot)
  s.move({ x: 121, y: 30 }, { x: 0, y: 0 }) // under 4 px
  s.up({ x: 121, y: 30 }, { x: 0, y: 0 })
  const board = readBoard(doc)
  const made = board.elements.find((e) => e.type === "rect" && e.id !== "s")!
  expect(made).toMatchObject({ x: 148, y: 0, w: 100, h: 60, style: { color: "green" }, text: "" })
  expect(arrows(c)[0]).toMatchObject({ from: { shape: "s", side: "right" }, to: { shape: made.id, side: "left" } })
  expect([...c.selection]).toEqual([made.id])
  c.undo()
  expect(readBoard(doc).elements.map((e) => e.id)).toEqual(["s"])
})

test("the spawned copy slides along the side past what stands in its spot", () => {
  const { c } = open(boardOf(el("s", 0, 0), el("block", 148, 0)))
  c.select(["s"])
  press(c, rightDot).up(rightDot, { x: 0, y: 0 })
  const made = readBoard(doc).elements.find((e) => e.id !== "s" && e.id !== "block" && e.type === "rect")!
  expect(made.x).toBe(148)
  expect(made.y).not.toBe(0)
  expect(made.y + made.h <= 0 || made.y >= 60).toBe(true)
})

test("an end handle: drop over an item glues, over empty space leaves a free point; the other end stays; one undo step", () => {
  const base = [el("s", 0, 0), el("t", 300, 200), el("u", 600, 0)]
  const { c } = open(boardOf(...base, link({ shape: "s", side: "right" }, { shape: "t", side: "left" })))
  c.select(["a"])
  let s = press(c, { x: 300, y: 230 }) // the end handle at t's left side
  s.move({ x: 610, y: 30 }, { x: 0, y: 0 })
  s.up({ x: 610, y: 30 }, { x: 0, y: 0 })
  expect(arrows(c)[0]).toMatchObject({ from: { shape: "s", side: "right" }, to: { shape: "u", side: "left" } })
  s = press(c, { x: 600, y: 30 }) // u's left side again
  s.move({ x: 500, y: 400 }, { x: 0, y: 0 })
  s.up({ x: 500, y: 400 }, { x: 0, y: 0 })
  expect(arrows(c)[0]).toMatchObject({ from: { shape: "s", side: "right" }, to: { x: 500, y: 400 } })
  c.undo()
  expect(arrows(c)[0]!.to).toMatchObject({ shape: "u" })
  expect(arrows(c)).toHaveLength(1)
})

test("a press on the end handle without moving changes nothing; Esc mid-drag restores the connector", () => {
  const { c } = open(boardOf(el("s", 0, 0), el("t", 300, 200), link({ shape: "s", side: "right" }, { shape: "t", side: "left" })))
  c.select(["a"])
  let s = press(c, { x: 300, y: 230 })
  s.up({ x: 300, y: 230 }, { x: 0, y: 0 })
  expect(arrows(c)[0]!.to).toEqual({ shape: "t", side: "left" })
  s = press(c, { x: 300, y: 230 })
  s.move({ x: 500, y: 400 }, { x: 0, y: 0 })
  expect(c.shown.elements.find((e) => e.id === "a")!.to).toEqual({ x: 500, y: 400 })
  s.cancel!()
  expect(c.shown.elements.find((e) => e.id === "a")!.to).toEqual({ shape: "t", side: "left" })
  expect(arrows(c)[0]!.to).toEqual({ shape: "t", side: "left" })
})

const routeOf = (c: BoardController) => routeArrow(c.elementAt("a")!, byId(c.shown))!
const zBoard = () => boardOf(el("s", 0, 0), el("t", 300, 200), link({ shape: "s", side: "right" }, { shape: "t", side: "left" }))

test("the pill drags an elbow's segment across its direction: stores the manual route (`via`); one undo step", () => {
  const { c } = open(zBoard())
  c.select(["a"])
  const s = press(c, { x: 200, y: 130 })
  s.move({ x: 160, y: 140 }, { x: 0, y: 0 }) // only the x travel counts for a vertical segment
  s.up({ x: 160, y: 140 }, { x: 0, y: 0 })
  expect(arrows(c)[0]!.via).toEqual([160, 30, 160, 230])
  expect(routeOf(c).points).toEqual([{ x: 100, y: 30 }, { x: 160, y: 30 }, { x: 160, y: 230 }, { x: 300, y: 230 }])
  c.undo()
  expect(arrows(c)[0]!.via).toBeUndefined()
})

test("a pill drag keeps the offset it was grabbed at, and a click without travel stores nothing", () => {
  const { c } = open(zBoard())
  c.select(["a"])
  const s = press(c, { x: 204, y: 124 }) // inside the pill (centre 200,130), 4 px off it
  s.move({ x: 204, y: 124 }, { x: 0, y: 0 })
  expect(c.shown.elements.find((e) => e.id === "a")!.via).toBeUndefined() // no jump on press
  s.up({ x: 204, y: 124 }, { x: 0, y: 0 })
  expect(arrows(c)[0]!.via).toBeUndefined()
  const d = press(c, { x: 204, y: 124 })
  d.move({ x: 164, y: 124 }, { x: 0, y: 0 })
  d.up({ x: 164, y: 124 }, { x: 0, y: 0 })
  expect(arrows(c)[0]!.via).toEqual([160, 30, 160, 230])
})

test("a horizontal segment moves up and down; an end segment keeps its anchor and gains a bend", () => {
  const { c } = open(zBoard())
  c.select(["a"])
  const s = press(c, { x: 250, y: 230 }) // the last segment, into t
  s.move({ x: 250, y: 190 }, { x: 0, y: 0 })
  s.up({ x: 250, y: 190 }, { x: 0, y: 0 })
  const pts = routeOf(c).points
  expect(pts[0]).toEqual({ x: 100, y: 30 })
  expect(pts.at(-1)).toEqual({ x: 300, y: 230 })
  expect(pts.length).toBeGreaterThan(4)
  expect(pts.slice(1).every((p, i) => p.x === pts[i]!.x || p.y === pts[i]!.y)).toBe(true) // still orthogonal
})

test("Esc puts a dragged segment back", () => {
  const { c } = open(zBoard())
  c.select(["a"])
  const s = press(c, { x: 200, y: 130 })
  s.move({ x: 150, y: 130 }, { x: 0, y: 0 })
  expect(c.shown.elements.find((e) => e.id === "a")!.via).toBeDefined()
  s.cancel!()
  expect(c.shown.elements.find((e) => e.id === "a")!.via).toBeUndefined()
  expect(arrows(c)[0]!.via).toBeUndefined()
})

const routedBoard = () => boardOf(el("s", 0, 0), el("t", 300, 200), link({ shape: "s", side: "right" }, { shape: "t", side: "left" }, { via: [160, 30, 160, 230] }))

test("dragging an end handle drops the manual route", () => {
  const { c } = open(routedBoard())
  c.select(["a"])
  const s = press(c, { x: 300, y: 230 })
  s.move({ x: 500, y: 400 }, { x: 0, y: 0 })
  s.up({ x: 500, y: 400 }, { x: 0, y: 0 })
  expect(arrows(c)[0]).toMatchObject({ to: { x: 500, y: 400 } })
  expect(arrows(c)[0]!.via).toBeUndefined()
})

test("resetRoute goes back to the automatic route in one undo step", () => {
  const { c } = open(routedBoard())
  c.select(["a"])
  c.resetRoute()
  expect(arrows(c)[0]!.via).toBeUndefined()
  c.undo()
  expect(arrows(c)[0]!.via).toEqual([160, 30, 160, 230])
})

test("double click on a pill resets the route (the controller side of it: grab kind segment)", () => {
  const { c } = open(routedBoard())
  c.select(["a"])
  expect(c.grabAt({ x: 160, y: 130 })?.kind).toBe("segment")
})

test("a curved connector's knob bows the curve: it stores bend, keeps the grab offset, one undo step, Esc cancels", () => {
  const { c } = open(boardOf(el("s", 0, 0), el("t", 300, 200), link({ shape: "s", side: "right" }, { shape: "t", side: "left" }, { route: "curved" })))
  c.select(["a"])
  const knob = pathHandles(routeArrow(c.elementAt("a")!, byId(c.board)), 1)[0]!
  expect(knob.axis).toBe("curve")
  expect(grabKey(c.grabAt(knob.at)!)).toBe("bend-curve")
  const s = press(c, { x: knob.at.x + 3, y: knob.at.y + 3 })
  s.move({ x: knob.at.x + 3, y: knob.at.y + 3 }, { x: 0, y: 0 })
  expect(c.shown.elements.find((e) => e.id === "a")!.bend ?? 0.5).toBeCloseTo(0.5, 5) // pressed off the knob's centre: no jump
  s.cancel!()
  expect(arrows(c)[0]!.bend).toBeUndefined()
  const drag = press(c, knob.at)
  drag.move({ x: knob.at.x + 40, y: knob.at.y - 40 }, { x: 0, y: 0 })
  drag.up({ x: knob.at.x + 40, y: knob.at.y - 40 }, { x: 0, y: 0 })
  const bend = arrows(c)[0]!.bend!
  expect(bend).toBeLessThan(0.5) // the chord runs down and right; its left normal points down-left, so up-right is the other side
  const mid = curveMid(routeArrow(arrows(c)[0]!, byId(readBoard(doc)))!)
  expect(Math.hypot(mid.x - (knob.at.x + 40), mid.y - (knob.at.y - 40))).toBeLessThan(Math.hypot(40, 40)) // moved towards the pointer
  c.undo()
  expect(arrows(c)[0]!.bend).toBeUndefined()
})

test("read-only boards show no dots and have no handles to grab", () => {
  const { c, overlays } = open(boardOf(el("s", 0, 0), el("t", 300, 200), link({ shape: "s", side: "right" }, { shape: "t", side: "left" })), true)
  c.select(["s"])
  expect(overlays.at(-1)!.plus).toBeNull()
  expect(c.grabAt(rightDot)).toBeNull()
  c.select(["a"])
  expect(c.grabAt({ x: 300, y: 230 })).toBeNull()
})

test("dots show for one selected editable item, hide while dragging and for a locked one", () => {
  const { c, overlays } = open(boardOf(el("s", 0, 0), el("l", 500, 0, { locked: "all" })))
  c.select(["s"])
  expect(overlays.at(-1)!.plus).toEqual({ x: 0, y: 0, w: 100, h: 60 })
  c.setInteracting(true)
  expect(overlays.at(-1)!.plus).toBeNull()
  c.setInteracting(false)
  c.select(["l"])
  expect(overlays.at(-1)!.plus).toBeNull()
  c.select(["s", "l"])
  expect(overlays.at(-1)!.plus).toBeNull()
})

test("the Arrow tool uses the same drag: free end, glued end, short click ignored, same item ignored", () => {
  const { c } = open(boardOf(el("s", 0, 0), el("t", 300, 200)))
  const draw = (from: { x: number; y: number }, to: { x: number; y: number }) => { c.tool = "arrow"; const s = TOOLS.arrow.down(c, from, { shiftKey: false, screen: from })!; s.move(to, from); s.up(to, from) }
  draw({ x: 50, y: 30 }, { x: 305, y: 230 })
  expect(arrows(c)[0]).toMatchObject({ from: { shape: "s" }, to: { shape: "t", side: "left" } })
  draw({ x: 700, y: 500 }, { x: 900, y: 500 })
  expect(arrows(c)[1]).toMatchObject({ from: { x: 700, y: 500 }, to: { x: 900, y: 500 } })
  draw({ x: 700, y: 500 }, { x: 703, y: 502 })
  draw({ x: 20, y: 20 }, { x: 80, y: 40 })
  expect(arrows(c)).toHaveLength(2)
})

test("a connector released on empty canvas offers a shape there; completeDrop makes it, glues the end, one undo step", () => {
  const drops: ConnectorDrop[] = []
  const { c } = open(boardOf(el("s", 0, 0)), false, drops)
  c.select(["s"])
  const s = press(c, rightDot)
  s.move({ x: 300, y: 200 }, { x: 0, y: 0 })
  s.up({ x: 300, y: 200 }, { x: 30, y: 20 })
  const [a] = arrows(c)
  expect(drops).toEqual([{ connectorId: a!.id, at: { x: 300, y: 200 }, screen: { x: 30, y: 20 }, side: "left" }])
  c.completeDrop(drops[0]!, "hexagon")
  const made = readBoard(doc).elements.find((e) => e.id !== "s" && e.type === "rect")!
  expect(made).toMatchObject({ shape: "hexagon", x: 300 })
  expect(arrows(c)[0]!.to).toEqual({ shape: made.id, side: "left" })
  c.undo()
  expect(readBoard(doc).elements.some((e) => e.id === made.id)).toBe(false)
  expect(arrows(c)[0]!.to).toEqual({ x: 300, y: 200 })
})

test("no drop offer when the end lands on an item, with Alt held, or when an end handle is dragged", () => {
  const drops: ConnectorDrop[] = []
  const { c } = open(boardOf(el("s", 0, 0), el("t", 300, 200)), false, drops)
  c.select(["s"])
  const onItem = press(c, rightDot)
  onItem.move({ x: 350, y: 230 }, { x: 0, y: 0 })
  onItem.up({ x: 350, y: 230 }, { x: 0, y: 0 })
  c.select(["s"])
  c.noSnap = true
  const held = press(c, rightDot)
  held.move({ x: 600, y: 400 }, { x: 0, y: 0 })
  held.up({ x: 600, y: 400 }, { x: 0, y: 0 })
  c.noSnap = false
  expect(drops).toHaveLength(0)
  c.select([arrows(c)[0]!.id])
  const end = press(c, { x: 300, y: 230 }) // the handle on the glued end
  end.move({ x: 700, y: 500 }, { x: 0, y: 0 })
  end.up({ x: 700, y: 500 }, { x: 0, y: 0 })
  expect(drops).toHaveLength(0)
})

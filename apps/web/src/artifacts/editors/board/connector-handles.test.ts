import { type BoardElement, byId, curveMid, routeArrow } from "@zorel/board-core"
import { expect, test } from "vitest"
import { endHandleAt, grabKey, grabOf, pathHandles, plusBoxOf } from "./connector-handles"
import { hoverCursor } from "./handle-cursors"
import { plusPoint } from "./handles"

const rect = (id: string, x: number, y: number, extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id, type: "rect", x, y, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "blue" }, text: "", ...extra }) as BoardElement
const link = (from: BoardElement["from"], to: BoardElement["to"], extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id: "a", type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from, to, route: "elbow", ...extra }) as BoardElement
const shapes = (...els: BoardElement[]) => byId({ background: "default", elements: els })

const z = link({ shape: "s", side: "right" }, { shape: "t", side: "left" })
const world = shapes(rect("s", 0, 0), rect("t", 300, 200))

test("path handles: a pill on the middle of every segment of an elbow, sliding across it", () => {
  const hs = pathHandles(routeArrow(z, world), 1)
  expect(hs).toEqual([
    { at: { x: 150, y: 30 }, axis: "y", index: 0 }, { at: { x: 200, y: 130 }, axis: "x", index: 1 }, { at: { x: 250, y: 230 }, axis: "y", index: 2 }
  ])
  const vertical = link({ shape: "s", side: "bottom" }, { shape: "t", side: "top" })
  expect(pathHandles(routeArrow(vertical, shapes(rect("s", 0, 0), rect("t", 200, 300))), 1)[1]).toMatchObject({ axis: "y" })
  // L route: two segments, two pills.
  expect(pathHandles(routeArrow(link({ shape: "s", side: "right" }, { shape: "t", side: "top" }), world), 1)).toHaveLength(2)
})

test("a segment too short on screen gets no pill (it would sit on the end handle), a zoomed-in one gets it", () => {
  expect(pathHandles(routeArrow(z, world), 0.2).map((h) => h.index)).toEqual([1]) // 100 px * 0.2 = 20 < 28; the middle is 200 * 0.2 = 40
  expect(pathHandles(routeArrow(z, world), 0.1)).toEqual([])
})

test("a curved connector has a knob at the middle of the curve", () => {
  const r = routeArrow({ ...z, route: "curved" }, world)!
  expect(pathHandles(r, 1)).toEqual([{ at: curveMid(r), axis: "curve" }])
})

test("no pill on a straight line or without a route", () => {
  expect(pathHandles(routeArrow({ ...z, route: "straight" }, world), 1)).toEqual([])
  expect(pathHandles(null, 1)).toEqual([])
})

test("the pill's hit area is 24 px across at any zoom", () => {
  expect(grabOf(z, world, { x: 211, y: 130 }, 1)).toMatchObject({ kind: "segment", index: 1 })
  expect(grabOf(z, world, { x: 213, y: 130 }, 1)).toBeNull()
  expect(grabOf(z, world, { x: 200 + 11 / 4, y: 130 }, 4)).toMatchObject({ kind: "segment" })
})

test("end handles: the end wins over the start, the area is constant on screen, free ends work", () => {
  const r = routeArrow(z, world)
  expect(endHandleAt(r, { x: 103, y: 30 }, 1)).toBe("from")
  expect(endHandleAt(r, { x: 297, y: 230 }, 1)).toBe("to")
  expect(endHandleAt(r, { x: 150, y: 30 }, 1)).toBeNull()
  expect(endHandleAt(r, { x: 103, y: 30 }, 4)).toBeNull() // 3 world px = 12 screen px
  const loose = routeArrow(link({ shape: "s", side: "right" }, { x: 400, y: 30 }), world)
  expect(endHandleAt(loose, { x: 401, y: 31 }, 1)).toBe("to")
})

test("grabOf: a shape's dot, a connector's end handle and pill; handles beat nothing else because they are asked first", () => {
  const s = rect("s", 0, 0)
  const dot = plusPoint(s, "right", 1)
  expect(grabOf(s, new Map(), dot, 1)).toEqual({ kind: "plus", id: "s", side: "right" })
  expect(grabOf(s, new Map(), { x: 50, y: 30 }, 1)).toBeNull()
  expect(grabOf(z, world, { x: 100, y: 30 }, 1)).toEqual({ kind: "end", id: "a", end: "from" })
  expect(grabOf(z, world, { x: 200, y: 131 }, 1)).toEqual({ kind: "segment", id: "a", index: 1, axis: "x" })
})

test("dots only on editable, unlocked shapes, notes, text and frames", () => {
  expect(plusBoxOf(rect("s", 0, 0), true)).toEqual({ x: 0, y: 0, w: 100, h: 60 })
  expect(plusBoxOf(rect("s", 0, 0), false)).toBeNull()
  expect(plusBoxOf(rect("s", 0, 0, { locked: "all" }), true)).toBeNull()
  expect(plusBoxOf(rect("s", 0, 0, { type: "image" }), true)).toBeNull()
  expect(plusBoxOf(rect("s", 0, 0, { type: "frame" }), true)).not.toBeNull()
  expect(plusBoxOf(z, true)).toBeNull()
})

test("cursors: the dot, the end handle and the pill each have one; they win over the box handles", () => {
  const at = (key: string) => hoverCursor({ box: { x: 0, y: 0, w: 10, h: 10 }, p: { x: 0, y: 0 }, zoom: 1, onBody: false, base: "default", grab: key })
  expect([at("plus"), at("end"), at("bend-x"), at("bend-y")]).toEqual(["crosshair", "grab", "ew-resize", "ns-resize"])
  expect(grabKey({ kind: "segment", id: "a", index: 0, axis: "y" })).toBe("bend-y")
  expect(grabKey({ kind: "bend", id: "a" })).toBe("bend-curve")
})

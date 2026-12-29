import { type Board, type BoardElement, byId, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { FRAME_TAB, frameTab, onTab, PILL_ZOOM, tabReach, tabScale } from "./frame-tab"

const frame = (extra: Record<string, unknown> = {}) => ({ id: "f", type: "frame" as const, x: 100, y: 200, w: 300, style: { color: "default", ...extra } })
const el = (id: string, type: BoardElement["type"], x: number, y: number, w: number, h: number): BoardElement =>
  ({ id, type, x, y, w, h, rotation: 0, frameId: null, style: { color: "default" }, text: "" })
const around = (...others: BoardElement[]) => {
  const board: Board = { background: "default", elements: [el("f", "frame", 100, 200, 300, 400), ...others] }
  return { index: new SpatialIndex(board), shapes: byId(board) }
}

test("the tab sits above the frame's top-left corner, 24 tab px high with a 6 px gap, as wide as the frame minus 8", () => {
  const { box, s, pill } = frameTab(frame(), 1)
  expect(s).toBe(1)
  expect(pill).toBe(true)
  expect(box).toEqual({ x: 100, y: 200 - 24 - FRAME_TAB.gap, w: 292, h: 24 })
})

test("near 100% the tab stays constant on screen (world size grows), zoomed in it grows with the zoom", () => {
  expect(tabScale(0.5)).toBe(2)
  expect(frameTab(frame(), PILL_ZOOM).box.h * PILL_ZOOM).toBeCloseTo(24)
  expect(tabScale(3)).toBe(1)
  expect(frameTab(frame(), 3).box.h * 3).toBe(72) // a tab pixel is a world unit at 100%: it scales with the zoom
})

test("zoomed out it is bare text above the frame, constant on screen and as wide as the frame", () => {
  const { box, px, pill, pad } = frameTab(frame(), 0.1, around())
  expect([pill, pad]).toEqual([false, 0])
  expect(px * 0.1).toBeCloseTo(13)
  expect(box.w).toBe(300)
  expect(box.y + box.h).toBeCloseTo(200 - 30)
})

test("the bare title shrinks to the room under what is above it, never under its world size", () => {
  const near = around(el("a", "rect", 150, 100, 80, 60)) // bottom at 160: 40 of room
  const t = frameTab(frame(), 0.1, near)
  expect(t.box.y).toBeCloseTo(160)
  expect(t.px).toBeLessThan(frameTab(frame(), 0.1).px)
  expect(frameTab(frame(), 0.1, around(el("a", "rect", 150, 100, 80, 99))).px).toBe(FRAME_TAB.font)
  // Beside the frame, or a connector crossing it, takes no room.
  expect(frameTab(frame(), 0.1, around(el("a", "rect", 400, 100, 80, 99), el("c", "arrow", 100, 100, 300, 99))).px).toBeCloseTo(130)
})

test("a nested frame's title stays under its parent's top edge", () => {
  expect(frameTab(frame(), 0.1, around(el("p", "frame", 0, 150, 600, 600))).box.y).toBeCloseTo(150)
})

test("a narrow frame keeps the minimum room; a bigger title size makes a taller tab", () => {
  expect(frameTab({ ...frame(), w: 20 }, 1).box.w).toBe(FRAME_TAB.minRoom)
  expect(frameTab(frame({ fontPx: 20 }), 1).box.h).toBe(31)
})

test("hit test: inside the title only; the bar clears it by the reach", () => {
  expect(onTab(frame(), 1, { x: 150, y: 185 })).toBe(true)
  expect(onTab(frame(), 1, { x: 150, y: 210 })).toBe(false) // inside the frame
  expect(onTab(frame(), 1, { x: 450, y: 185 })).toBe(false) // right of the tab
  expect(tabReach(frame(), 1)).toBe(32)
  expect(tabReach(frame(), PILL_ZOOM) * PILL_ZOOM).toBeCloseTo(32)
  const near = around(el("a", "rect", 150, 100, 80, 60))
  expect(onTab(frame(), 0.1, { x: 150, y: 180 }, near)).toBe(true)
  expect(onTab(frame(), 0.1, { x: 150, y: 120 }, near)).toBe(false) // the neighbour, not the title
  expect(onTab(frame(), 0.1, { x: 150, y: 120 })).toBe(true)
})

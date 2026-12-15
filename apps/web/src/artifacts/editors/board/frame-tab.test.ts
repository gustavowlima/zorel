import { expect, test } from "vitest"
import { FRAME_TAB, frameTab, onTab, tabReach, tabScale } from "./frame-tab"

const frame = (extra: Record<string, unknown> = {}) => ({ type: "frame" as const, x: 100, y: 200, w: 300, style: { color: "default", ...extra } })

test("the tab sits above the frame's top-left corner, 24 tab px high with a 6 px gap, as wide as the frame minus 8", () => {
  const { box, s } = frameTab(frame(), 1)
  expect(s).toBe(1)
  expect(box).toEqual({ x: 100, y: 200 - 24 - FRAME_TAB.gap, w: 292, h: 24 })
})

test("zoomed out the tab stays constant on screen (world size grows), zoomed in it grows with the zoom", () => {
  expect(tabScale(0.5)).toBe(2)
  expect(frameTab(frame(), 0.5).box.h).toBe(48)
  expect(tabScale(3)).toBe(1)
  expect(frameTab(frame(), 3).box.h * 3).toBe(72) // a tab pixel is a world unit at 100%: it scales with the zoom
})

test("a narrow frame keeps the minimum room; a bigger title size makes a taller tab", () => {
  expect(frameTab({ ...frame(), w: 20 }, 1).box.w).toBe(FRAME_TAB.minRoom)
  expect(frameTab(frame({ fontPx: 20 }), 1).box.h).toBe(31)
})

test("hit test: inside the tab only; the bar clears it by the reach", () => {
  expect(onTab(frame(), 1, { x: 150, y: 185 })).toBe(true)
  expect(onTab(frame(), 1, { x: 150, y: 210 })).toBe(false) // inside the frame
  expect(onTab(frame(), 1, { x: 450, y: 185 })).toBe(false) // right of the tab
  expect(tabReach(frame(), 1)).toBe(32)
  expect(tabReach(frame(), 0.5)).toBe(64)
})

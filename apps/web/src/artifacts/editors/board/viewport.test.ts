import { expect, test } from "vitest"
import { fit, identity, toScreen, toWorld, visibleRect, zoomAt } from "./viewport"

test("zooming at a point keeps the world point under it", () => {
  const v = zoomAt({ zoom: 1, panX: 30, panY: -10 }, 2, { x: 200, y: 120 })
  const world = toWorld({ zoom: 1, panX: 30, panY: -10 }, { x: 200, y: 120 })
  expect(toScreen(v, world).x).toBeCloseTo(200)
  expect(toScreen(v, world).y).toBeCloseTo(120)
  expect(v.zoom).toBe(2)
})

test("zoom is clamped", () => {
  expect(zoomAt(identity(), 1000, { x: 0, y: 0 }).zoom).toBe(8)
  expect(zoomAt(identity(), 0.0001, { x: 0, y: 0 }).zoom).toBe(0.05)
})

test("fit centres a box and an empty board shows the origin in the middle", () => {
  const v = fit({ x: 100, y: 100, w: 400, h: 200 }, 1000, 600)
  const mid = toScreen(v, { x: 300, y: 200 })
  expect(mid.x).toBeCloseTo(500)
  expect(mid.y).toBeCloseTo(300)
  expect(fit(null, 800, 400)).toEqual({ zoom: 1, panX: 400, panY: 200 })
})

test("the visible rectangle follows pan and zoom", () => {
  expect(visibleRect({ zoom: 2, panX: -100, panY: 0 }, 400, 200)).toEqual({ x: 50, y: 0, w: 200, h: 100 })
})

test("fit leaves room at the bottom for the floating tool row", () => {
  const v = fit({ x: 0, y: 0, w: 400, h: 1000 }, 1000, 600, 64, 56)
  expect(toScreen(v, { x: 0, y: 0 }).y).toBeGreaterThanOrEqual(64 - 0.001)
  expect(toScreen(v, { x: 0, y: 1000 }).y).toBeLessThanOrEqual(600 - 56 - 64 + 0.001)
})

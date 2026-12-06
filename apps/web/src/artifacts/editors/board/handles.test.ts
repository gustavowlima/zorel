import { expect, test } from "vitest"
import { handleAt, resize } from "./handles"

const box = { x: 100, y: 100, w: 200, h: 100 }

test("a point near a corner grabs it, more precisely when zoomed in", () => {
  expect(handleAt(box, { x: 104, y: 98 }, 1)).toBe("nw")
  expect(handleAt(box, { x: 304, y: 204 }, 1)).toBe("se")
  expect(handleAt(box, { x: 106, y: 100 }, 4)).toBeNull()
  expect(handleAt(box, { x: 200, y: 150 }, 1)).toBeNull()
})

test("dragging a corner keeps the opposite one fixed", () => {
  expect(resize(box, "se", { x: 400, y: 300 })).toEqual({ x: 100, y: 100, w: 300, h: 200 })
  expect(resize(box, "nw", { x: 50, y: 40 })).toEqual({ x: 50, y: 40, w: 250, h: 160 })
})

test("dragging past the opposite corner flips the box and the size has a floor", () => {
  expect(resize(box, "se", { x: 20, y: 120 })).toEqual({ x: 20, y: 100, w: 80, h: 24 })
  expect(resize(box, "se", { x: 101, y: 101 }).w).toBe(24)
})

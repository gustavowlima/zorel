// The panel's mark is pure geometry: it tests without a canvas.
import { expect, test } from "bun:test"
import { cellsOf, glow } from "./hive-mark-rules"

test("the panel holds the whole mark, in its three tones, on a faint field", () => {
  const cells = cellsOf(700, 800, () => 0.5)
  const [top, middle, bottom, field] = [0, 1, 2, 3].map((tone) => cells.filter((c) => c.tone === tone))
  expect(Math.max(...top!.map((c) => c.y))).toBeLessThan(Math.min(...bottom!.map((c) => c.y)))
  expect(middle!.every((c) => c.x > 350 - 10)).toBe(true) // the diagonal cell sits right of the middle: a Z, not an S
  expect([...top!, ...middle!, ...bottom!].every((c) => c.x > 0 && c.x < 700 && c.y > 0 && c.y < 800)).toBe(true)
  expect(top!.length).toBe(middle!.length * 3) // every big cell is the same shape
  expect(field!.length).toBeGreaterThan(0)
  expect(cellsOf(0, 0)).toEqual([])
})

test("the light rises near the pointer and where a ring passes, falls when dimmed, and stays a valid opacity", () => {
  const cell = cellsOf(700, 800, () => 0.5).find((c) => c.tone === 0)!
  const far = { x: -1e4, y: -1e4 }
  const idle = glow(cell, { t: 0, level: 1, pointer: far })
  expect(glow(cell, { t: 0, level: 1, pointer: cell })).toBeGreaterThan(idle)
  expect(glow(cell, { t: 0, level: 0.45, pointer: far })).toBeLessThan(idle)
  expect(glow(cell, { t: 0, level: 1, pointer: far, ring: { x: cell.x, y: cell.y, reach: 0 } })).toBeGreaterThan(idle)
  for (let t = 0; t < 8000; t += 500) expect(glow(cell, { t, level: 1, pointer: cell })).toBeLessThanOrEqual(1)
})

import { expect, test } from "vitest"
import { COL_W, MAX_COL_W, MIN_COL_W, clampWidth, columnsOf, ROW_H, rowsOf, scrollInto, windowOf } from "./layout"

const ids = Array.from({ length: 10 }, (_, i) => `c${i}`)

test("without widths the columns are the default width and match the fixed arithmetic", () => {
  const cols = columnsOf(ids, undefined)
  expect(cols.total).toBe(10 * COL_W)
  expect(cols.pos(3)).toBe(3 * COL_W)
  expect(cols.at(3 * COL_W + 1)).toBe(3)
  expect(cols.window(0, 900)).toEqual({ start: 0, end: Math.min(10, windowOf(0, 900, COL_W, 10).end + 1) })
})

test("a width moves every column after it; at() finds the column back from an offset", () => {
  const cols = columnsOf(ids, { c1: 200, c2: 40 })
  expect([cols.size(0), cols.size(1), cols.size(2), cols.size(3)]).toEqual([COL_W, 200, 40, COL_W])
  expect(cols.pos(2)).toBe(COL_W + 200)
  expect(cols.pos(3)).toBe(COL_W + 240)
  for (const c of [0, 1, 2, 3, 9]) {
    expect(cols.at(cols.pos(c))).toBe(c)
    expect(cols.at(cols.pos(c) + cols.size(c) - 1)).toBe(c)
  }
  expect(cols.at(-5)).toBe(0)
  expect(cols.at(99_999)).toBe(9)
})

test("a dragged draft width wins over the stored one, only for its column", () => {
  const cols = columnsOf(ids, { c1: 200 }, { i: 1, px: 90 })
  expect(cols.size(1)).toBe(90)
  expect(cols.size(0)).toBe(COL_W)
})

test("window holds only the visible columns plus overscan, whatever the widths", () => {
  const wide = columnsOf(Array.from({ length: 500 }, (_, i) => `c${i}`), Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`c${i}`, 50 + (i % 7) * 40])))
  const w = wide.window(wide.pos(250), 900)
  expect(w.start).toBeLessThanOrEqual(250)
  expect(w.end).toBeGreaterThan(250)
  expect(w.end - w.start).toBeLessThan(40)
  expect(wide.window(0, 900).start).toBe(0)
  expect(wide.window(wide.total, 900).end).toBe(500)
})

test("no columns is not an error", () => {
  const none = columnsOf([], undefined)
  expect(none.total).toBe(0)
  expect(none.window(0, 100)).toEqual({ start: 0, end: 0 })
})

test("widths clamp", () => {
  expect(clampWidth(1)).toBe(MIN_COL_W)
  expect(clampWidth(99_999)).toBe(MAX_COL_W)
  expect(clampWidth(120.6)).toBe(121)
})

test("scrollInto leaves a frozen band uncovered", () => {
  expect(scrollInto(500, 600, 0, 300)).toBe(300)
  expect(scrollInto(100, 200, 150, 300)).toBe(100)
  expect(scrollInto(100, 200, 150, 300, 60)).toBe(40) // a 60px band covers the left edge
  expect(scrollInto(160, 200, 150, 300, 60)).toBe(100)
  expect(scrollInto(10, 20, 150, 300, 60)).toBe(0)
})

test("a hidden column takes no space and is never the one under the pointer", () => {
  const cols = columnsOf(ids, undefined, null, { c0: true, c2: true, c9: true })
  expect(cols.total).toBe(7 * COL_W)
  expect([cols.at(0), cols.at(COL_W), cols.at(99_999)]).toEqual([1, 3, 8])
})

test("rows on screen have their own heights, by the real row each one shows", () => {
  const rows = rowsOf({ count: 3, at: (d) => [4, 0, 2][d]! }, ids, { c0: 60 }, { i: 2, px: 40 })
  expect([rows.size(0), rows.size(1), rows.size(2), rows.total]).toEqual([ROW_H, 60, 40, ROW_H + 100])
})

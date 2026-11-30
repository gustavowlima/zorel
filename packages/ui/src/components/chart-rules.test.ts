import { expect, test } from "bun:test"
import { LABEL_GAP, MOST_TICKS, columnX, keyColumn, monotonePath, nearestColumn, niceTop, ticks, valueBetween } from "./chart-rules.ts"
import { meterTone } from "./meter-rules.ts"

test("a round top holds the peak", () => {
  expect(niceTop(0)).toBe(1)
  expect(niceTop(17.9)).toBe(20)
  expect(niceTop(3.2)).toBe(5)
  expect(niceTop(0.4)).toBe(0.5)
  expect(niceTop(100)).toBe(100)
})

// The boxes of the labels as the plot lays them out: centred on their column, held inside the plot.
const boxes = (shown: number[], xs: number[], width: number, label: number) => shown.map((i) => Math.min(Math.max(xs[i]! - label / 2, 0), Math.max(width - label, 0)))

test("the axis keeps its ends and today, names six at most and never overlaps", () => {
  for (let columns = 2; columns <= 31; columns++) {
    for (const width of [180, 320, 560, 900]) {
      for (const label of [28, 44, 64]) {
        const xs = Array.from({ length: columns }, (_, i) => (i / (columns - 1)) * width)
        const shown = ticks(xs, width, label, [0, columns - 1])
        const where = `${columns} columns, ${width} px, ${label} px labels: ${shown}`
        expect(shown.length, where).toBeLessThanOrEqual(MOST_TICKS)
        expect(shown[0], where).toBe(0)
        if (width >= 2 * label + LABEL_GAP) expect(shown[shown.length - 1], `today is named: ${where}`).toBe(columns - 1)
        const b = boxes(shown, xs, width, label)
        for (let i = 1; i < b.length; i++) expect(b[i]! - b[i - 1]!, `overlap: ${where}`).toBeGreaterThanOrEqual(label + LABEL_GAP)
      }
    }
  }
  // A marked column beats the regular one beside it.
  const xs = Array.from({ length: 10 }, (_, i) => i * 20)
  const marked = ticks(xs, 180, 44, [0, 9, 5])
  expect(marked).toContain(5)
  expect(marked).not.toContain(4)
  expect(marked).not.toContain(6)
  expect(ticks([], 10, 10, [0])).toEqual([])
})

test("a monotone curve stays between its points and never dips under the baseline", () => {
  // Values at or over zero (y grows downward, baseline at 100): no control point passes the baseline or the points' range.
  const pts = [0, 40, 40, 0, 90].map((v, i) => ({ x: i * 25, y: 100 - v }))
  const path = monotonePath(pts)
  expect(path.startsWith("M0 100")).toBe(true)
  const numbers = [...path.matchAll(/C([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)/g)]
  expect(numbers.length).toBe(pts.length - 1)
  for (const m of numbers) for (const y of [m[2], m[4]]) expect(Number(y)).toBeLessThanOrEqual(100 + 1e-6)
  // A flat run stays flat (no swing between equal points).
  const flat = [...monotonePath([{ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 20, y: 5 }]).matchAll(/C[\d.-]+ ([\d.-]+) [\d.-]+ ([\d.-]+)/g)]
  for (const m of flat) expect([m[1], m[2]]).toEqual(["5", "5"])
  expect(monotonePath([])).toBe("")
  expect(monotonePath([{ x: 1, y: 2 }])).toBe("M1 2")
})

test("a value between two columns is the straight line between them", () => {
  expect(valueBetween([0, 10, 20], 0.5)).toBe(5)
  expect(valueBetween([0, 10, 20], 2)).toBe(20)
  expect(valueBetween([], 1)).toBe(0)
})

test("the pointer takes the nearest column and the keys move the readout within the ends", () => {
  expect(nearestColumn(5, 0)).toBe(0)
  expect(nearestColumn(5, 0.26)).toBe(1)
  expect(nearestColumn(5, 2)).toBe(4)
  expect(nearestColumn(1, 0.7)).toBe(0)
  expect(columnX(0, 1)).toBe(0.5)
  expect(columnX(4, 5)).toBe(1)
  expect(keyColumn("ArrowLeft", 0, 4)).toBe(0)
  expect(keyColumn("ArrowLeft", 3, 4)).toBe(2)
  expect(keyColumn("ArrowRight", 4, 4)).toBe(4)
  expect(keyColumn("Home", 3, 4)).toBe(0)
  expect(keyColumn("End", 1, 4)).toBe(4)
  expect(keyColumn("a", 1, 4)).toBeUndefined()
})

test("the fill warns from 60% or a crossing pace and is a danger from 80%", () => {
  expect(meterTone(0.2, false)).toBe("accent")
  expect(meterTone(0.59, false)).toBe("accent")
  expect(meterTone(0.6, false)).toBe("warning")
  expect(meterTone(0.3, true)).toBe("warning")
  expect(meterTone(0.79, true)).toBe("warning")
  expect(meterTone(0.8, false)).toBe("danger")
  expect(meterTone(1.2, true)).toBe("danger")
})

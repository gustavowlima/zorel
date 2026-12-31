import { expect, test } from "vitest"
import { linesOf, marksOf, placeOf } from "./trace"

test("the axis is marked at round times, never more than six", () => {
  expect(marksOf(10_000)).toEqual([0, 2000, 4000, 6000, 8000, 10_000])
  expect(marksOf(400)).toEqual([0, 100, 200, 300, 400])
  expect(marksOf(126_000)).toEqual([0, 30_000, 60_000, 90_000, 120_000])
  expect(marksOf(0)).toEqual([0])
  for (const span of [999, 61_000, 3_599_000, 9 * 86_400_000]) expect(marksOf(span).length).toBeLessThanOrEqual(7)
})

test("steps at the same time go on lines of their own, and a line is used again once free", () => {
  const step = (startedAt: number, endedAt: number) => ({ startedAt, endedAt })
  expect(linesOf([step(0, 10), step(2, 4), step(5, 6), step(10, 12)], 1)).toEqual([0, 1, 1, 0])
  expect(linesOf([step(0, 0), step(1, 1)], 5)).toEqual([0, 1]) // too short to see still takes its room
})

test("a stretch outside the axis stays inside it", () => {
  expect(placeOf({ from: 100, to: 200 }, 150, 400)).toEqual({ left: 0.5, width: 0.5 })
  expect(placeOf({ from: 100, to: 100 }, 100, 100)).toEqual({ left: 0, width: 0 })
})

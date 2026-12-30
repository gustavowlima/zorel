import { expect, test } from "vitest"
import { activityGrid, type ActivityDay } from "./profile-activity-rules"

const DAY = 86_400_000
const SUNDAY = Date.UTC(2026, 11, 13)
const run = (tokens: number[], start = SUNDAY): ActivityDay[] => tokens.map((t, i) => ({ day: start + i * DAY, tokens: t }))

test("the map starts on a Sunday: the days before the first one are empty slots", () => {
  const monday = SUNDAY + DAY
  const grid = activityGrid(run([5, 5], monday), "daily")
  expect(grid.weeks).toHaveLength(1)
  expect(grid.weeks[0]!.map((c) => c?.day)).toEqual([undefined, monday, monday + DAY, undefined, undefined, undefined, undefined])
})

test("daily colours each day by its place among the used ones, so one very busy day does not fade the others", () => {
  const grid = activityGrid(run([0, 10, 20, 30, 9_000]), "daily")
  expect(grid.weeks[0]!.slice(0, 5).map((c) => c?.level)).toEqual([0, 1, 2, 3, 4])
})

test("weekly gives a whole week one colour, relative to the busiest week", () => {
  const grid = activityGrid(run([10, 0, 0, 0, 0, 0, 0, 5, 5, 0, 0, 0, 0, 0]), "weekly")
  expect(grid.weeks[0]!.map((c) => c?.level)).toEqual(Array(7).fill(4))
  expect(grid.weeks[1]!.map((c) => c?.level)).toEqual(Array(7).fill(4))
})

test("cumulative never fades: each day is at least as strong as the one before", () => {
  const grid = activityGrid(run([0, 3, 0, 4, 0, 0, 3]), "cumulative")
  const levels = grid.weeks.flat().map((c) => c?.level ?? 0)
  expect(levels[0]).toBe(0)
  expect(levels).toEqual([...levels].sort((a, b) => a - b))
  expect(levels[6]).toBe(4)
})

test("month labels sit on the week in which a month begins", () => {
  const grid = activityGrid(run(Array(35).fill(1), Date.UTC(2026, 11, 6)), "daily") // Dec 6 → Jan 9
  expect(grid.months.map((m) => m.week)).toEqual([0, 4])
})

test("a first month that would crowd the next label goes unlabelled", () => {
  const grid = activityGrid(run(Array(21).fill(1), Date.UTC(2026, 11, 20)), "daily") // Dec 20 → Jan 9
  expect(grid.months.map((m) => m.week)).toEqual([2])
})

test("no days, no map", () => {
  expect(activityGrid([], "daily")).toEqual({ weeks: [], months: [] })
})

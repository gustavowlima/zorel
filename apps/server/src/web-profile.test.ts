import { expect, test } from "bun:test"
import { streaks } from "./web-profile"

test("streaks: the longest run, and the one that reaches today or yesterday", () => {
  expect(streaks([])).toEqual({ longestStreak: 0, currentStreak: 0 })
  expect(streaks([false, false])).toEqual({ longestStreak: 0, currentStreak: 0 })
  expect(streaks([true, true, true, false, true, true])).toEqual({ longestStreak: 3, currentStreak: 2 })
  // Today has not started yet: yesterday's run still counts.
  expect(streaks([false, true, true, true, false])).toEqual({ longestStreak: 3, currentStreak: 3 })
  // Two empty days end it.
  expect(streaks([true, true, false, false])).toEqual({ longestStreak: 2, currentStreak: 0 })
})

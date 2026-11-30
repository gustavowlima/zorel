import { expect, test } from "vitest"
import { monthStart, shiftMonth, weeks } from "./calendar"

test("a month is laid out in weeks from Monday", () => {
  // 1 December 2026 is a Tuesday: one blank cell before it, and the last week ends on a blank.
  const rows = weeks("2026-12-17")
  expect(rows).toHaveLength(5)
  expect(rows[0]![0]).toBeNull()
  expect(rows[0]![1]).toBe("2026-12-01")
  expect(rows[4]![3]).toBe("2026-12-31")
  expect(rows[4]![4]).toBeNull()
  expect(rows.flat().filter(Boolean)).toHaveLength(31) // each day once
})

test("a month that starts on a Monday has no blank before it", () => {
  expect(weeks("2026-06-20")[0]![0]).toBe("2026-06-01") // 1 June 2026 is a Monday
})

test("the month moves a step and lands on its first day", () => {
  expect(shiftMonth("2026-12-09", 1)).toBe("2027-01-01")
  expect(shiftMonth("2027-01-31", -1)).toBe("2026-12-01")
  expect(shiftMonth("2026-01-31", 1), "a shorter month takes its first day").toBe("2026-02-01")
  expect(shiftMonth("2026-01-15", -13)).toBe("2024-12-01")
  expect(monthStart("2026-03-05")).toBe("2026-03-01")
})

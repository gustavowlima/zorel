import { expect, test } from "bun:test"
import { clearReservations, estimateOf, periodStart, release, RESERVE_FLOOR, reserve } from "./budget.ts"
import { parseAgentBudget } from "./policy.ts"

const local = (y: number, m: number, d: number, h = 12, min = 0, s = 0, ms = 0) => new Date(y, m, d, h, min, s, ms).getTime()

test("period starts: the day, the week from Monday, the month, in local time", () => {
  expect(new Date(2026, 11, 14).getDay()).toBe(1) // the Monday the week tests start from
  // Tuesday 15 December 2026
  expect(periodStart("day", local(2026, 11, 15))).toBe(local(2026, 11, 15, 0))
  expect(periodStart("day", local(2026, 11, 15, 23, 59, 59, 999))).toBe(local(2026, 11, 15, 0))
  expect(periodStart("week", local(2026, 11, 15))).toBe(local(2026, 11, 14, 0)) // the Monday before
  expect(periodStart("week", local(2026, 11, 14, 0))).toBe(local(2026, 11, 14, 0)) // Monday 00:00 opens the week
  expect(periodStart("week", local(2026, 11, 20, 23, 59, 59, 999))).toBe(local(2026, 11, 14, 0)) // Sunday closes it
  expect(periodStart("week", local(2026, 11, 21, 0))).toBe(local(2026, 11, 21, 0)) // the next Monday
  expect(periodStart("month", local(2026, 11, 31, 23))).toBe(local(2026, 11, 1, 0))
  expect(periodStart("month", local(2027, 0, 1, 0))).toBe(local(2027, 0, 1, 0)) // the year turns
})

test("the estimate is the average of the recent turns, never under the floor; no history gives the floor", () => {
  expect(estimateOf([])).toBe(RESERVE_FLOOR)
  expect(estimateOf([100, 300])).toBe(RESERVE_FLOOR)
  expect(estimateOf([5000, 7000, 6000])).toBe(6000)
  expect(estimateOf([2001, 2002])).toBe(2002) // rounds up
})

test("reservations of turns running at once count against the budget together", () => {
  clearReservations()
  const day = { tokens: 5000, period: "day" as const }
  expect(reserve("a", "t1", day, 0, 2000)).toBe(true)
  expect(reserve("a", "t2", day, 0, 2000)).toBe(true)
  expect(reserve("a", "t3", day, 0, 2000)).toBe(false) // 4000 held + 2000 is over 5000
  expect(reserve("b", "t4", day, 0, 2000)).toBe(true) // another agent has its own room
  release("a", "t1")
  expect(reserve("a", "t3", day, 0, 2000)).toBe(true)
  expect(reserve("a", "t5", day, 1000, 2000)).toBe(false) // the period's tokens count too: 1000 + 4000 + 2000
})

test("release is idempotent; an absent or zero budget is unlimited and holds nothing", () => {
  clearReservations()
  const month = { tokens: 2000, period: "month" as const }
  expect(reserve("a", "t1", undefined, 9e9, 2000)).toBe(true)
  expect(reserve("a", "t2", { tokens: 0, period: "month" }, 9e9, 2000)).toBe(true)
  release("a", "t1")
  release("a", "t1")
  expect(reserve("a", "t3", month, 0, 2000)).toBe(true) // the released one gave its room back once, not twice
  expect(reserve("a", "t4", month, 0, 1)).toBe(false)
})

test("the stored budget parses; unreadable or wrong shapes mean none", () => {
  expect(parseAgentBudget('{"tokens":5000,"period":"week"}')).toEqual({ tokens: 5000, period: "week" })
  expect(parseAgentBudget(undefined)).toBeUndefined()
  expect(parseAgentBudget("")).toBeUndefined()
  expect(parseAgentBudget("{not json")).toBeUndefined()
  expect(parseAgentBudget('{"tokens":"5000","period":"week"}')).toBeUndefined()
  expect(parseAgentBudget('{"tokens":5000,"period":"year"}')).toBeUndefined()
  expect(parseAgentBudget("null")).toBeUndefined()
})

import { expect, test } from "bun:test"
import { BudgetPeriod, periodStart } from "@zorel/contracts/budget"
import { Effect, Schema } from "effect"
import { estimateOf, makeBudgets, RESERVE_FLOOR } from "./budget.ts"

const local = (y: number, m: number, d: number, h = 12, min = 0, s = 0, ms = 0) => new Date(y, m, d, h, min, s, ms).getTime()

// A store stub: the period's tokens are whatever the test sets, the recent turns are empty (the floor estimate).
const factory = (spent: () => number) =>
  Effect.runPromise(
    makeBudgets({
      store: {
        agentTokensSince: () => Effect.sync(spent),
        recentTurnTokens: () => Effect.succeed([])
      }
    })
  )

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

test("reservations of turns running at once count against the budget together", async () => {
  const budgets = await factory(() => 0)
  const day = { tokens: 5000, period: "day" as const }
  const take = (agentId: string, turnId: string) => Effect.runPromise(budgets.reserve(agentId, turnId, day))
  expect(await take("a", "t1")).toBe(true)
  expect(await take("a", "t2")).toBe(true)
  expect(await take("a", "t3")).toBe(false) // the estimate is the floor: 4000 held + 2000 is over 5000
  expect(await take("b", "t4")).toBe(true) // another agent has its own room
  await Effect.runPromise(budgets.release("a", "t1"))
  expect(await take("a", "t3")).toBe(true)
})

test("the period's tokens count against the budget too", async () => {
  let spent = 5000
  const budgets = await factory(() => spent)
  const day = { tokens: 6000, period: "day" as const }
  expect(await Effect.runPromise(budgets.reserve("a", "t1", day))).toBe(false) // 5000 + 2000 is over 6000
  spent = 1000
  expect(await Effect.runPromise(budgets.reserve("a", "t1", day))).toBe(true) // 1000 + 2000 fits
  spent = 3000
  expect(await Effect.runPromise(budgets.reserve("a", "t2", day))).toBe(false) // 3000 + 2000 held + 2000 is over 6000
})

test("two turns of one agent reserving at the same moment cannot both take the last room", async () => {
  const budgets = await factory(() => 0)
  const room = { tokens: 3000, period: "month" as const }
  const results = await Effect.runPromise(
    Effect.all([budgets.reserve("a", "t1", room), budgets.reserve("a", "t2", room)], { concurrency: "unbounded" })
  )
  expect(results.filter((taken) => taken).length).toBe(1)
})

test("release is idempotent: a released reservation gives its room back once, not twice", async () => {
  const budgets = await factory(() => 0)
  const month = { tokens: 2000, period: "month" as const }
  expect(await Effect.runPromise(budgets.reserve("a", "t1", month))).toBe(true)
  await Effect.runPromise(budgets.release("a", "t1"))
  await Effect.runPromise(budgets.release("a", "t1"))
  expect(await Effect.runPromise(budgets.reserve("a", "t3", month))).toBe(true)
  expect(await Effect.runPromise(budgets.reserve("a", "t4", { tokens: 2000, period: "month" }))).toBe(false)
})

test("the budget's period is one of day, week, month: the agent row refuses anything else", () => {
  expect(Schema.decodeUnknownSync(BudgetPeriod)("week")).toBe("week")
  expect(() => Schema.decodeUnknownSync(BudgetPeriod)("year")).toThrow()
})

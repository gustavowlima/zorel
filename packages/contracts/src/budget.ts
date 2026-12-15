// An agent's token budget: the tokens (input + output) it may use per calendar period. The engine reserves against it
// (apps/server runtime/budget.ts); the UI reads the same period starts for its pace. Weeks start on Monday.
import { Schema } from "effect"

export const BUDGET_PERIODS = ["day", "week", "month"] as const
export const BudgetPeriod = Schema.Literals(BUDGET_PERIODS)
export type BudgetPeriod = typeof BudgetPeriod.Type

// Start of the calendar period holding `now` (epoch ms), server local time. One function per period.
const PERIOD_START: Record<BudgetPeriod, (d: Date) => Date> = {
  day: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()),
  week: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)),
  month: (d) => new Date(d.getFullYear(), d.getMonth(), 1)
}
export const periodStart = (period: BudgetPeriod, now: number): number => PERIOD_START[period](new Date(now)).getTime()

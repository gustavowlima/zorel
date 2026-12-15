// An agent's token budget per period (preference agentBudget:<agentId>, parsed by policy.ts). A turn reserves an estimate
// of its tokens when it starts; the reservations of the turns running now live here, in memory. They are empty after a
// restart, which ends the running turns anyway. A turn's real tokens are read from the store, not from here.

export const BUDGET_PERIODS = ["day", "week", "month"] as const
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number]
// tokens: input + output over the period; 0 is the same as no budget.
export type AgentBudget = { tokens: number; period: BudgetPeriod }

// Start of the calendar period holding `now`, server local time; weeks start on Monday. One function per period.
const PERIOD_START: Record<BudgetPeriod, (d: Date) => Date> = {
  day: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()),
  week: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)),
  month: (d) => new Date(d.getFullYear(), d.getMonth(), 1)
}
export const periodStart = (period: BudgetPeriod, now: number): number => PERIOD_START[period](new Date(now)).getTime()

// A turn reserves the average of its agent's recent turns, and never less than the floor (a new agent has no history).
export const RESERVE_FLOOR = 2_000
export const RESERVE_TURNS = 10
export const estimateOf = (recent: ReadonlyArray<number>): number =>
  recent.length === 0 ? RESERVE_FLOOR : Math.max(RESERVE_FLOOR, Math.ceil(recent.reduce((a, b) => a + b, 0) / recent.length))

// agent id → turn id → tokens reserved.
const reserved = new Map<string, Map<string, number>>()
// Counts the releases that gave tokens back. A turn saves its real tokens before it releases, so a reader that saw this
// count move must read the store again (see run-turn.ts reserveBudget).
let releases = 0
export const releaseCount = (): number => releases

const heldBy = (agentId: string): number => [...(reserved.get(agentId)?.values() ?? [])].reduce((a, b) => a + b, 0)

// A budget limits turns only when it has tokens; absent or 0 is unlimited.
export const isLimited = (budget: AgentBudget | undefined): budget is AgentBudget => !!budget && budget.tokens > 0

// Takes the estimate when the period's tokens plus the other turns' reservations and this estimate fit the budget.
// Synchronous: two turns of one agent checking at the same moment cannot both take the last room.
export const reserve = (agentId: string, turnId: string, budget: AgentBudget | undefined, spent: number, estimate: number): boolean => {
  if (!isLimited(budget)) return true
  if (spent + heldBy(agentId) + estimate > budget.tokens) return false
  const turns = reserved.get(agentId) ?? new Map<string, number>()
  turns.set(turnId, estimate)
  reserved.set(agentId, turns)
  return true
}

// Gives a turn's reservation back. Idempotent: a turn that reserved nothing has nothing to give back.
export const release = (agentId: string, turnId: string): void => {
  const turns = reserved.get(agentId)
  if (!turns?.delete(turnId)) return
  if (turns.size === 0) reserved.delete(agentId)
  releases++
}

// Tests only: a fresh process starts with no reservations.
export const clearReservations = (): void => reserved.clear()

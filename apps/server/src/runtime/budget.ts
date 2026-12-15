import { type BudgetPeriod, periodStart } from "@zorel/contracts/budget"
import { Effect, Semaphore } from "effect"
import type { Repository } from "../db.ts"

// An agent's token budget (its agents row: tokenBudget per budgetPeriod). A turn reserves an estimate of its tokens when
// it starts; the reservations of the turns running now live in the factory below, one per runtime. They are empty after
// a restart, which ends the running turns anyway. A turn's real tokens are read from the store, not from here.

// tokens: input + output over the period. Only a budget with tokens is made (run-turn.ts): no budget is unlimited.
export type AgentBudget = { tokens: number; period: BudgetPeriod }

// A turn reserves the average of its agent's recent turns, and never less than the floor (a new agent has no history).
export const RESERVE_FLOOR = 2_000
export const RESERVE_TURNS = 10
export const estimateOf = (recent: ReadonlyArray<number>): number =>
  recent.length === 0 ? RESERVE_FLOOR : Math.max(RESERVE_FLOOR, Math.ceil(recent.reduce((a, b) => a + b, 0) / recent.length))

// The reads and the reservations run one at a time, under one semaphore: two turns of one agent checking at the same
// moment cannot both take the last room. A turn saves its real tokens before it releases, so a reader holding the lock
// never misses an end: the release waits for the reader, or the reader's read already has the saved tokens. The worst
// case counts a finishing turn twice (its tokens and its reservation), which is conservative.
export const makeBudgets = ({ store }: { store: Pick<Repository, "agentTokensSince" | "recentTurnTokens"> }) =>
  Effect.gen(function* () {
    // agent id → turn id → tokens reserved.
    const reserved = new Map<string, Map<string, number>>()
    const lock = yield* Semaphore.make(1)
    const heldBy = (agentId: string): number => [...(reserved.get(agentId)?.values() ?? [])].reduce((a, b) => a + b, 0)
    return {
      // Takes the estimate when the period's tokens plus the other turns' reservations and this estimate fit the budget.
      reserve: (agentId: string, turnId: string, budget: AgentBudget) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const spent = yield* store.agentTokensSince(agentId, periodStart(budget.period, Date.now()))
            const estimate = estimateOf(yield* store.recentTurnTokens(agentId, RESERVE_TURNS))
            if (spent + heldBy(agentId) + estimate > budget.tokens) return false
            const turns = reserved.get(agentId) ?? new Map<string, number>()
            turns.set(turnId, estimate)
            reserved.set(agentId, turns)
            return true
          })
        ),
      // Gives a turn's reservation back. Idempotent: a turn that reserved nothing has nothing to give back.
      release: (agentId: string, turnId: string) =>
        lock.withPermits(1)(
          Effect.sync(() => {
            const turns = reserved.get(agentId)
            if (!turns?.delete(turnId)) return
            if (turns.size === 0) reserved.delete(agentId)
          })
        )
    }
  })
export type Budgets = Effect.Success<ReturnType<typeof makeBudgets>>

// Route health and failover (ARCHITECTURE §6.1): which routes a turn may take, and which are set aside for now.
import type { Agent, FailoverTarget, FailureReason } from "@zorel/contracts"
import { Effect } from "effect"
import type { AccountRow, TurnRow } from "../db.ts"
import { splitModel } from "../engines.ts"
import type { RuntimeBase } from "./core.ts"
import { backupsOf } from "./policy.ts"

// The time failover reads. Tests move it instead of waiting for a real reset window (a loaded machine can overrun any short one).
export const clock = { now: () => Date.now() }

export const makeFailover = ({ store }: RuntimeBase) =>
  Effect.gen(function* () {
    // A route is { model, account }. The turn starts on the first ready one; when it fails before acting
    // and the reason is one failover helps with, it moves to the next. A limit holds the account until its
    // reset (persisted, so the primary comes back by itself); other errors skip the route for 10 min.
    // Kept in the preferences (spec 011) so a restart doesn't try again a route still set aside: the default login at
    // its limit (no account row to hold it) and any route skipped for another failure.
    const skipped = new Map<string, { until: number; reason: FailureReason }>()
    const SET_ASIDE_KEY = "setAsideRoutes"
    const savedRoutes = yield* store.preference(SET_ASIDE_KEY)
    if (savedRoutes) {
      try {
        const now = clock.now()
        for (const [key, v] of Object.entries(JSON.parse(savedRoutes) as Record<string, { until: number; reason: FailureReason }>)) if (typeof v?.until === "number" && v.until > now) skipped.set(key, v)
      } catch {
        yield* Effect.logWarning("set-aside routes unreadable: starting with none")
      }
    }
    const setAside = (key: string, v: { until: number; reason: FailureReason }) =>
      Effect.suspend(() => {
        const now = clock.now()
        skipped.set(key, v)
        for (const [k, x] of skipped) if (x.until <= now) skipped.delete(k)
        return store.setPreference(SET_ASIDE_KEY, JSON.stringify(Object.fromEntries(skipped)))
      })
    const routeKey = (model: string, account: AccountRow | undefined) => (account ? `account:${account.id}` : `provider:${splitModel(model).provider}`)
    // Why this route can't be used now, and until when (undefined: ready).
    const held = (model: string, account: AccountRow | undefined): { until: number; reason: FailureReason } | undefined => {
      const now = clock.now()
      if (account?.limitedUntil && account.limitedUntil > now) return { until: account.limitedUntil, reason: "limit" }
      const key = routeKey(model, account)
      const skip = skipped.get(key)
      if (skip && skip.until <= now) skipped.delete(key) // ready again (the saved copy drops it on the next write or start)
      return skip && skip.until > now ? skip : undefined
    }
    // Routes of this turn: its own model first, then the alternatives (the agent's list, else the default one in
    // Settings). Each route at most once.
    const routesOf = (row: TurnRow, agent: Agent | undefined, global: ReadonlyArray<FailoverTarget>): FailoverTarget[] => {
      const all = [{ model: row.model, accountId: row.accountId }, ...backupsOf(agent, global)]
      return all.filter((r, i) => all.findIndex((x) => x.model === r.model && x.accountId === r.accountId) === i)
    }
    return { setAside, routeKey, held, routesOf }
  })
export type Failover = Effect.Success<ReturnType<typeof makeFailover>>

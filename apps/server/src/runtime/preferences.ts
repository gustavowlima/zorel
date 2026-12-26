// The stored preferences the runtime reads, parsed: the numeric limits (their bounds and defaults are the LIMITS table
// in @zorel/contracts) and the default backup models. A stored value is text: "" or absent is the default, and a value that
// cannot be read is the default too, never an exception.
import { type Agent, type FailoverTarget, LIMITS, type LimitName } from "@zorel/contracts"
import { Effect } from "effect"
import type { Repository } from "../db"

// The preference keys. A limit's key is its name, the same as its field in Preferences.
export const MAX_RUNNING_KEY = "maxRunning"
export const MAX_PER_CHAT_KEY = "maxPerChat"
export const MAX_OPEN_TASKS_KEY = "maxOpenTasks"
export const MAX_AUTOMATIC_KEY = "maxAutomaticPerHour"
export const MAX_AUTOMATIC_DEFAULT = LIMITS.maxAutomaticPerHour.default
export const SESSION_MAX_CONTEXT_KEY = "sessionMaxContext"
// Input tokens past which the next turn starts a fresh session from the summary. The default; the preference overrides it,
// read once per turn (Settings › General, Agents; its bounds are in the LIMITS table).
export const SESSION_MAX_CONTEXT = LIMITS.sessionMaxContext.default

// A count limit: absent or "" is the default; a number is floored; a negative or non-number is the default.
const parseCount = (name: LimitName, stored: string | undefined | null): number => {
  const { default: fallback } = LIMITS[name]
  const n = stored === undefined || stored === null || stored === "" ? fallback : Number(stored)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}
// The preference as stored ("" or absent: the default); never negative. How many agents may work at once, across chats.
export const parseMaxRunning = (stored: string | undefined | null): number => parseCount("maxRunning", stored)
// How many of one chat's agents may work at once (Settings › General; 0 = no limit, the default).
export const parseMaxPerChat = (stored: string | undefined | null): number => parseCount("maxPerChat", stored)
// How many tasks one chat may wait for at once. 0 never comes from the settings; it reads as the default.
export const parseMaxOpenTasks = (stored: string | undefined | null): number => parseCount("maxOpenTasks", stored) || LIMITS.maxOpenTasks.default
// How many automatic turns (webhook, watch, schedule, day start; not "Run now", not a message or a hand-off) one agent's
// routines may start per rolling hour. 0 = unlimited. Counted from the turns table, so a restart does not reset it.
export const parseMaxAutomatic = (stored: string | undefined | null): number => parseCount("maxAutomaticPerHour", stored)

// The stored value: absent or empty is the default; a number is clamped to the range (fractions floored); anything
// else is the default, with a warning, so a typo cannot disable the reset or make every turn start over.
export const parseSessionMaxContext = (stored: string | undefined | null): Effect.Effect<number> => {
  const { min, max, default: fallback } = LIMITS.sessionMaxContext
  const text = (stored ?? "").trim()
  if (text === "") return Effect.succeed(fallback)
  const n = Number(text)
  if (!Number.isFinite(n)) return Effect.logWarning("the session context limit is not a number; using the default", { stored: text, default: fallback }).pipe(Effect.as(fallback))
  return Effect.succeed(Math.min(max, Math.max(min, Math.floor(n))))
}

// Every limit as the runtime reads it now, by name (the Preferences fields and the workspace bundle).
export const readLimits = (store: Pick<Repository, "preference">) =>
  Effect.all({
    maxRunning: store.preference(MAX_RUNNING_KEY).pipe(Effect.map(parseMaxRunning)),
    maxPerChat: store.preference(MAX_PER_CHAT_KEY).pipe(Effect.map(parseMaxPerChat)),
    maxOpenTasks: store.preference(MAX_OPEN_TASKS_KEY).pipe(Effect.map(parseMaxOpenTasks)),
    maxAutomaticPerHour: store.preference(MAX_AUTOMATIC_KEY).pipe(Effect.map(parseMaxAutomatic)),
    sessionMaxContext: store.preference(SESSION_MAX_CONTEXT_KEY).pipe(Effect.flatMap(parseSessionMaxContext))
  })

// The default backup models (Settings › General, §6.1), as JSON; unreadable or absent: none.
export const FAILOVER_KEY = "failover"
export const parseFailover = (stored: string | undefined | null): FailoverTarget[] => {
  try {
    const list: unknown = JSON.parse(stored ?? "[]")
    return Array.isArray(list) ? list.filter((t): t is FailoverTarget => typeof t?.model === "string" && (t.accountId === null || typeof t.accountId === "string")) : []
  } catch (e) {
    Effect.runSync(Effect.logWarning("the default backup models are unreadable; using none", { cause: String(e) }))
    return []
  }
}
// A turn's backups: the agent's own list when it has one, else the default list (empty: no failover).
export const backupsOf = (agent: Agent | undefined, global: ReadonlyArray<FailoverTarget>): ReadonlyArray<FailoverTarget> =>
  agent && agent.failover.length > 0 ? agent.failover : global

// The numeric server limits, in one table. Each limit's preference key is its name (the same as its field in
// Preferences), so the name is the only key. The bounds and defaults live here because the wire schemas (api.ts,
// workspace.ts) and the server's parsers (runtime/preferences.ts) both read them.
export interface Limit {
  readonly min: number
  /** The largest value accepted; Infinity where there is no upper bound (maxAutomaticPerHour). */
  readonly max: number
  readonly default: number
}

export const LIMITS = {
  // How many agents may be at work at once, across chats (the rest wait for a free slot); 0 = no limit.
  maxRunning: { min: 0, max: 32, default: 4 },
  // How many of one chat's agents may work at once; 0 = no limit (the default).
  maxPerChat: { min: 0, max: 8, default: 0 },
  // How many tasks one chat may have given out and still wait for.
  maxOpenTasks: { min: 1, max: 12, default: 4 },
  // Automatic turns (webhook, watch, schedule, day start) one agent's routines may start per hour; 0 = no limit.
  maxAutomaticPerHour: { min: 0, max: Number.POSITIVE_INFINITY, default: 30 },
  // Input tokens past which a chat's next turn starts a fresh session from the summary.
  sessionMaxContext: { min: 8_000, max: 400_000, default: 60_000 }
} satisfies Record<string, Limit>

export type LimitName = keyof typeof LIMITS
export const LIMIT_NAMES = Object.keys(LIMITS) as LimitName[]

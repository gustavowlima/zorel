// The routines as a list: what needs the person first (a failed or waiting run), then the ones that are on (soonest first,
// then what runs when something happens or on demand), then the paused ones.
import { DAY_MS, dayOf, todayAt } from "../agenda/time"
export interface RoutineLike {
  id: string
  enabled: boolean
  onDayStart: boolean
  nextRunAt: number | null
  dayRanOn: string | null
  watch: unknown | null
  token: string | null
}

/** A routine's state: on, paused, or on and waiting for the person (one of its runs asks for approval). */
export type Status = "active" | "paused" | "waiting"
export const statusOf = (enabled: boolean, waiting: boolean): Status => (!enabled ? "paused" : waiting ? "waiting" : "active")

export type Group = "attention" | "active" | "paused"

/**
 * When a routine runs next: its schedule's next time; for "when my day starts", the usual start today (when it hasn't
 * run today and the time hasn't passed) or tomorrow; null when off or not timed.
 */
function nextAt(r: RoutineLike, now: number, dayStart: number): number | null {
  if (!r.enabled) return null
  if (!r.onDayStart) return r.nextRunAt
  const today = todayAt(now, dayStart)
  const ranToday = r.dayRanOn === dayOf(now)
  return ranToday || today < now ? today + DAY_MS : today
}

interface Slot<R> {
  routine: R
  at: number | null
}

export function agenda<R extends RoutineLike>(routines: readonly R[], now: number, dayStart: number, needsAttention: (r: R) => boolean = () => false): Array<{ group: Group; slots: Array<Slot<R>> }> {
  const rank = (s: Slot<R>) => s.at ?? (s.routine.watch !== null || s.routine.token !== null ? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER)
  const slots = routines.map((routine) => ({ routine, at: nextAt(routine, now, dayStart) })).sort((a, b) => rank(a) - rank(b))
  const of = (s: Slot<R>): Group => (!s.routine.enabled ? "paused" : needsAttention(s.routine) ? "attention" : "active")
  return (["attention", "active", "paused"] as const).flatMap((group) => {
    const mine = slots.filter((s) => of(s) === group)
    return mine.length > 0 ? [{ group, slots: mine }] : []
  })
}

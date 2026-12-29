// The routines as an agenda (apps/desktop routines/mod.rs): timed ones by day (soonest first), then what runs when
// something happens, what runs only on demand, and what is off.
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

/** What a routine's status pill says: on, paused, or on and waiting for the person (one of its runs asks for approval). */
export type Status = "active" | "paused" | "waiting"
export const statusOf = (enabled: boolean, waiting: boolean): Status => (!enabled ? "paused" : waiting ? "waiting" : "active")

/** The agenda's groups that aren't a day, in order. */
export type Group = { kind: "day"; at: number } | { kind: "events" } | { kind: "onDemand" } | { kind: "off" }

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

export function agenda<R extends RoutineLike>(routines: readonly R[], now: number, dayStart: number): Array<{ group: Group; slots: Array<Slot<R>> }> {
  const timed = routines
    .flatMap((routine) => {
      const at = nextAt(routine, now, dayStart)
      return at === null ? [] : [{ routine, at }]
    })
    .sort((a, b) => a.at - b.at)
  const out: Array<{ group: Group; slots: Array<Slot<R>> }> = []
  for (const { routine, at } of timed) {
    const last = out.at(-1)
    if (last?.group.kind === "day" && dayOf(last.group.at) === dayOf(at)) last.slots.push({ routine, at })
    else out.push({ group: { kind: "day", at }, slots: [{ routine, at }] })
  }
  const untimed = routines.filter((r) => nextAt(r, now, dayStart) === null)
  // Dispatch by lookup: each group and what puts a routine there.
  const rest: Array<[Group, (r: R) => boolean]> = [
    [{ kind: "events" }, (r) => r.enabled && (r.watch !== null || r.token !== null)],
    [{ kind: "onDemand" }, (r) => r.enabled && r.watch === null && r.token === null],
    [{ kind: "off" }, (r) => !r.enabled]
  ]
  for (const [group, has] of rest) {
    const slots = untimed.filter(has).map((routine) => ({ routine, at: null }))
    if (slots.length > 0) out.push({ group, slots })
  }
  return out
}

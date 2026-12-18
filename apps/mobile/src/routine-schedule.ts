// A routine's schedule in words (the phone's Rotinas). The sentences are the catalogue's (newRoutine.summary); this only picks
// the one that fits what the routine holds and fills in its days and time. A weekly cron (minute hour * * days) reads its
// days; a cron it can't read is not guessed at: the routine says it runs only when pressed.
import type { Routine } from "@zorel/contracts"

export type ScheduleKind = "weekly" | "once" | "monthly" | "dayStart" | "arrives" | "script" | "hand"
export type Schedule = { readonly kind: ScheduleKind; readonly vars?: Readonly<Record<string, string>> }
type RoutineLike = Pick<Routine, "cron" | "schedule" | "onDayStart" | "watch" | "token">
// The catalogue's words for the days: every day, and Monday to Friday, as the locale writes them.
export type DayWords = { readonly everyDay: string; readonly weekdays: string }

const pad = (n: number) => String(n).padStart(2, "0")
const clock = (h: number, m: number) => `${pad(h)}:${pad(m)}`

// The day-of-week numbers (0 = Sunday) of a cron weekday field: "*", "1-5", "1,3", "0" or a mix; undefined when unreadable.
const weekdaysOf = (field: string): ReadonlyArray<number> | undefined => {
  if (field === "*") return [0, 1, 2, 3, 4, 5, 6]
  const days = new Set<number>()
  for (const part of field.split(",")) {
    const m = /^([0-7])(?:-([0-7]))?$/.exec(part)
    if (!m) return undefined
    const from = Number(m[1])
    const to = m[2] === undefined ? from : Number(m[2])
    if (from > to) return undefined
    for (let d = from; d <= to; d++) days.add(d % 7) // cron's 7 is Sunday too
  }
  return [...days].sort((a, b) => a - b)
}

// A weekday's name in the locale: 7 January 2024 was a Sunday.
const dayName = (dow: number, locale: string) => new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + dow))

const weekly = (cron: string, locale: string, words: DayWords): Schedule | undefined => {
  const f = cron.trim().split(/\s+/)
  if (f.length !== 5 || f[2] !== "*" || f[3] !== "*") return undefined
  const [minute, hour] = [Number(f[0]), Number(f[1])]
  if (!Number.isInteger(minute) || !Number.isInteger(hour) || minute < 0 || minute > 59 || hour < 0 || hour > 23) return undefined
  const days = weekdaysOf(f[4] ?? "")
  if (!days || days.length === 0) return undefined
  const text =
    days.length === 7
      ? words.everyDay
      : days.length === 5 && days.every((d, i) => d === i + 1)
        ? words.weekdays
        : days.map((d) => dayName(d, locale)).join(", ")
  return { kind: "weekly", vars: { days: text, time: clock(hour, minute) } }
}

// The sentence for a routine: what starts it (the day's start, new news, a call address, a time), else "only when pressed".
export function scheduleOf(r: RoutineLike, locale: string, words: DayWords): Schedule {
  if (r.onDayStart) return { kind: "dayStart" }
  if (r.watch) return { kind: "arrives" }
  if (r.schedule?.kind === "once") {
    const [y, m, d] = r.schedule.date.split("-").map(Number) as [number, number, number]
    return { kind: "once", vars: { date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(y, m - 1, d)), time: r.schedule.time } }
  }
  if (r.schedule?.kind === "monthly") return { kind: "monthly", vars: { day: String(r.schedule.day), time: r.schedule.time } }
  if (r.cron) {
    const sched = weekly(r.cron, locale, words)
    if (sched) return sched
  }
  if (r.token) return { kind: "script" }
  return { kind: "hand" }
}

// Rotinas' groups: a timed routine runs in the morning or the afternoon; one with no time waits for something to happen
// (new news, the day's start, a script, a press).
export type Part = "morning" | "afternoon" | "event"
export const partOf = (s: Schedule): Part => {
  const time = s.vars?.time
  if (!time) return "event"
  return Number(time.slice(0, 2)) < 12 ? "morning" : "afternoon"
}

// Whether a routine belongs in a range of Rotinas' tabs (Hoje, Semana): one started by an event always; a timed one when
// it runs or ran within [from, to).
export const inRange = (r: Pick<Routine, "nextRunAt" | "lastRunAt">, s: Schedule, from: number, to: number) =>
  partOf(s) === "event" || [r.nextRunAt, r.lastRunAt].some((at) => at !== null && at >= from && at < to)

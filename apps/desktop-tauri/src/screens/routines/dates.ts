// Local-time helpers the routines screens share (crates/zorel-model format.rs: week_start, today_at, day_key, minutes_of,
// hm, day_times). Everything is the person's own clock; `at` is epoch milliseconds.
import { locale } from "@zorel/i18n"

export const DAY_MS = 86_400_000

/** Local midnight of the day `at` falls on, plus `minutes` (when the person's day starts). */
export function todayAt(at: number, minutes = 0): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime()
}

/** The weekday of a timestamp, 0 = Monday. */
export const weekdayIndex = (at: number): number => (new Date(at).getDay() + 6) % 7

/** Monday 00:00 (local) of the week `offset` weeks from the one `now` is in. */
export function weekStart(now: number, offset: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekdayIndex(now) + offset * 7).getTime()
}

/** The local date of a timestamp as YYYY-MM-DD (the engine's `dayRanOn`). */
export function dayKey(at: number): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** Minutes after local midnight. */
export const minutesOf = (at: number): number => {
  const d = new Date(at)
  return d.getHours() * 60 + d.getMinutes()
}

/** Minutes after midnight as a 24-hour clock: 570 → "09:30". */
export const hm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

/** A day's times every `step` minutes ("00:00", "00:15", …): what a time picker offers. */
export const dayTimes = (step: number): string[] => Array.from({ length: Math.ceil((24 * 60) / step) }, (_, i) => hm(i * step))

// A weekday's names as cron counts it (0 = Sunday), in the person's language.
const weekdayFormat = (style: "long" | "short") => new Intl.DateTimeFormat(locale(), { weekday: style, timeZone: "UTC" })
// 2024-01-07 is a Sunday: cron day 0.
const sunday = (cronDay: number) => Date.UTC(2024, 0, 7 + cronDay)
export const weekdayName = (cronDay: number): string => weekdayFormat("long").format(sunday(cronDay % 7))
/** "Mon" / "seg": the first three letters, as the GPUI client cuts them. */
export const weekdayAbbr = (cronDay: number): string => Array.from(weekdayName(cronDay)).slice(0, 3).join("")

/** "Dec 14" / "14 de dez". */
export const dayMonth = (at: number): string => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(at)
/** "Thursday, November 12". */
export const weekdayDate = (at: number): string => new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long" }).format(at)
/** 14:30, 24-hour. */
export const clock = (at: number): string => hm(minutesOf(at))

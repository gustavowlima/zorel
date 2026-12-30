// Dates and times as the app words them (ported from zorel-model `format.rs`, which spelled each language's forms because
// the native client had no Intl; here Intl does it). Every function reads the language from the catalog and the zone from
// this computer unless one is passed (the tests pass one). Ages and durations are the catalog package's `formatAge` and
// `formatDuration`; this file has the dates.
import { locale } from "@zorel/i18n"
import { dayOf, parseDay, systemZone, type Day } from "./time"

const formats = new Map<string, Intl.DateTimeFormat>()
function intl(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale()}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale(), options)
    formats.set(key, format)
  }
  return format
}

const utcNoon = (day: Day) => {
  const { year, month, day: d } = parseDay(day)!
  return Date.UTC(year, month - 1, d, 12)
}

/** Mar 4 / 4 de mar. */
export const dayMonth = (at: number, zone = systemZone()): string => intl({ timeZone: zone, month: "short", day: "numeric" }).format(at)

/** A medium date: Mar 4, 2025 / 4 de mar. de 2025. */
export const date = (at: number, zone = systemZone()): string => intl({ timeZone: zone, dateStyle: "medium" }).format(at)

/** The time of day: 02:30 PM / 14:30. */
export const clock = (at: number, zone = systemZone()): string =>
  intl({ timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(at)

/** 14:30 today; Mar 4 at 02:30 PM / 4 de mar., 14:30 on another day. */
export function time(at: number, now: number, zone = systemZone()): string {
  if (dayOf(at, zone) === dayOf(now, zone)) return clock(at, zone)
  return locale() === "en" ? `${dayMonth(at, zone)} at ${clock(at, zone)}` : `${dayMonth(at, zone)}, ${clock(at, zone)}`
}

/** The greeting's date: Thursday, November 12 / quinta-feira, 12 de novembro. */
export const weekdayDate = (at: number, zone = systemZone()): string =>
  intl({ timeZone: zone, weekday: "long", month: "long", day: "numeric" }).format(at)

/** A month and its year, a calendar's heading: December 2026 / dezembro de 2026. */
export const monthTitle = (first: Day): string => intl({ timeZone: "UTC", month: "long", year: "numeric" }).format(utcNoon(first))

/** The months a phone's calendar title has room for: December, or Dec – Jan across two. */
export function monthsTitle(first: Day, last: Day): string {
  if (parseDay(first)!.month === parseDay(last)!.month) return intl({ timeZone: "UTC", month: "long" }).format(utcNoon(first))
  return `${monthShort(first)} – ${monthShort(last)}`
}

const monthShort = (day: Day): string => intl({ timeZone: "UTC", month: "short" }).format(utcNoon(day)).replace(/\.$/, "")

/**
 * A span of days, short (a day-range field's text): Nov 16 – Nov 22, 2026 / 16 nov – 22 nov 2026. The year is written
 * once when both ends share it; one day is that day alone.
 */
export function daySpan(start: Day, end: Day): string {
  const english = locale() === "en"
  const parts = (day: Day) => parseDay(day)!
  const short = (day: Day) => (english ? `${monthShort(day)} ${parts(day).day}` : `${parts(day).day} ${monthShort(day)}`)
  const full = (day: Day) => (english ? `${short(day)}, ${parts(day).year}` : `${short(day)} ${parts(day).year}`)
  if (start === end) return full(start)
  return parts(start).year === parts(end).year ? `${short(start)} – ${full(end)}` : `${full(start)} – ${full(end)}`
}

const weekdayLong = (index: number): string =>
  intl({ timeZone: "UTC", weekday: "long" }).format(Date.UTC(2024, 0, 1 + index, 12)) // 2024-01-01 is a Monday

/** A weekday's name as cron counts it (0 = Sunday): Monday / segunda-feira. */
export const weekdayName = (cronDay: number): string => weekdayLong((cronDay + 6) % 7)

/** A weekday's short name as cron counts it (0 = Sunday): Mon / seg. */
export const weekdayAbbr = (cronDay: number): string => weekdayName(cronDay).slice(0, 3)

/** A weekday's short name (Mon / seg) and the day of the month, for a calendar's column head. */
export function weekdayShort(at: number, zone = systemZone()): { name: string; number: number } {
  const day = dayOf(at, zone)
  const index = (new Date(utcNoon(day)).getUTCDay() + 6) % 7
  return { name: weekdayLong(index).slice(0, 3), number: parseDay(day)!.day }
}

/** Minutes after midnight as a 24-hour clock: 9:30 becomes "09:30". */
export const hm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

/** A day's times every `step` minutes ("00:00", "00:15", ...): what a time picker offers. */
export const dayTimes = (step: number): string[] => Array.from({ length: Math.ceil((24 * 60) / step) }, (_, i) => hm(i * step))

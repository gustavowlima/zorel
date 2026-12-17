// Dates for Usage (zorel-model's format.rs, on Intl). The engine writes a day as its date's UTC midnight, so its label is read in UTC (a
// local read of its noon can land on the next day in a far zone); a moment ("resets 14:30") is read in the person's zone.
import { locale } from "@zorel/i18n"

const dayMonthFormat = (utc: boolean) => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", ...(utc ? { timeZone: "UTC" } : {}) })

/** "Nov 12" / "12 de nov.", of a UTC day. */
export const dayMonthUtc = (at: number): string => dayMonthFormat(true).format(at)

/** "Nov 12" / "12 de nov.", in the person's zone. */
export const dayMonth = (at: number): string => dayMonthFormat(false).format(at)

/** "02:30 PM" / "14:30". */
export const clock = (at: number): string => new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", hour12: locale() === "en" }).format(at)

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/** 14:30 today; "Mar 4 at 02:30 PM" / "4 de mar., 14:30" on another day. */
export function time(at: number, now: number): string {
  if (sameDay(at, now)) return clock(at)
  return locale() === "en" ? `${dayMonth(at)} at ${clock(at)}` : `${dayMonth(at)}, ${clock(at)}`
}

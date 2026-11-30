// Dates and times for the rows of part B, in the person's language (Intl; no library).
import { locale } from "@zorel/i18n"

const fmt = (options: Intl.DateTimeFormatOptions, at: number): string => new Intl.DateTimeFormat(locale(), options).format(at)

/** "Mar 4" (and the year when it isn't this one). */
export const dayMonth = (at: number, now = Date.now()): string =>
  fmt(new Date(at).getFullYear() === new Date(now).getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" }, at)

/** "14:05": the time of day. */
export const clock = (at: number): string => fmt({ hour: "2-digit", minute: "2-digit" }, at)

/** The time of day today; the day and month otherwise. */
export const time = (at: number, now = Date.now()): string => (new Date(at).toDateString() === new Date(now).toDateString() ? clock(at) : dayMonth(at, now))

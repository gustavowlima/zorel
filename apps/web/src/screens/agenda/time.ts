// Local time without a date library (spec 036): the person's clock read through Intl, with the zone explicit so the
// rules are testable in any zone and across a time change. Ported from zorel-model's `format.rs` (week_start, today_at,
// earliest, minutes_of, ...), where jiff did this; the DST tests came with it.
//
// A civil day is the text "YYYY-MM-DD" (it sorts as a date does and reads as the engine's `dayRanOn`).

export const DAY_MS = 86_400_000
const MINUTE_MS = 60_000

/** A local calendar day, "2026-12-24". */
export type Day = string

/** This computer's zone. */
export const systemZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

interface Civil {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

const formats = new Map<string, Intl.DateTimeFormat>()
const formatIn = (zone: string) => {
  let format = formats.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric"
    })
    formats.set(zone, format)
  }
  return format
}

/** The clock's fields at an instant, in `zone`. */
function civilAt(ms: number, zone = systemZone()): Civil & { second: number } {
  const got: Record<string, number> = {}
  for (const part of formatIn(zone).formatToParts(ms)) if (part.type !== "literal") got[part.type] = Number(part.value)
  return { year: got.year!, month: got.month!, day: got.day!, hour: got.hour! % 24, minute: got.minute!, second: got.second! }
}

/** How far the zone's clock is ahead of UTC at an instant, in ms. */
function offsetAt(ms: number, zone = systemZone()): number {
  const c = civilAt(ms, zone)
  return Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second) - Math.floor(ms / 1000) * 1000
}

const sameClock = (a: Civil, b: Civil) =>
  a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute

/**
 * The instant a civil time names in `zone`: the earlier one when the clock repeats it, null when the clock skips it (the
 * gap is never moved back by its length). A zone's offset changes by far less than a day, so the offsets a day before
 * and a day after hold every instant the time can name.
 */
export function earliestIn(civil: Civil, zone = systemZone()): number | null {
  const guess = Date.UTC(civil.year, civil.month - 1, civil.day, civil.hour, civil.minute)
  const offsets = new Set([offsetAt(guess - DAY_MS, zone), offsetAt(guess + DAY_MS, zone)])
  const hits = [...offsets].map((offset) => guess - offset).filter((at) => sameClock(civilAt(at, zone), civil))
  return hits.length > 0 ? Math.min(...hits) : null
}

// ---- civil days ------------------------------------------------------------------------------------------------

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

export const dayOfParts = (year: number, month: number, day: number): Day => `${pad(year, 4)}-${pad(month)}-${pad(day)}`

/** The year, month and day a key names; null for any other text, or a day that does not exist (2026-02-31). */
export function parseDay(key: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(year, month - 1, day))
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? { year, month, day } : null
}

const utcOf = (day: Day): number => {
  const parts = parseDay(day)
  if (!parts) throw new Error(`not a day: ${day}`)
  return Date.UTC(parts.year, parts.month - 1, parts.day)
}

/** The day `n` days after `day` (before when negative). */
export function addDays(day: Day, n: number): Day {
  const at = new Date(utcOf(day) + n * DAY_MS)
  return dayOfParts(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate())
}

/** Days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: Day, b: Day): number => Math.round((utcOf(b) - utcOf(a)) / DAY_MS)

/** The weekday of a day, 0 = Monday. */
export const weekdayOfDay = (day: Day): number => (new Date(utcOf(day)).getUTCDay() + 6) % 7

/** The local day of an instant. */
export function dayOf(ms: number, zone = systemZone()): Day {
  const c = civilAt(ms, zone)
  return dayOfParts(c.year, c.month, c.day)
}

/** Minutes after local midnight. */
export function minutesOf(ms: number, zone = systemZone()): number {
  const c = civilAt(ms, zone)
  return c.hour * 60 + c.minute
}

/** The weekday of an instant, 0 = Monday. */
export const weekdayIndex = (ms: number, zone = systemZone()): number => weekdayOfDay(dayOf(ms, zone))

/**
 * The first instant of a day. Where the clock skips midnight (some zones change at 00:00) the day starts at the first
 * time that exists.
 */
export function startOfDay(day: Day, zone = systemZone()): number {
  const { year, month, day: d } = parseDay(day)!
  for (let minutes = 0; minutes < 24 * 60; minutes += 30) {
    const at = earliestIn({ year, month, day: d, hour: Math.floor(minutes / 60), minute: minutes % 60 }, zone)
    if (at !== null) return at
  }
  throw new Error(`no instant on ${day} in ${zone}`)
}

/** The instant `minutes` after midnight on `day`, local; null when the clock skips it. */
export function atMinutes(day: Day, minutes: number, zone = systemZone()): number | null {
  const { year, month, day: d } = parseDay(day)!
  return earliestIn({ year, month, day: d, hour: Math.floor(minutes / 60), minute: minutes % 60 }, zone)
}

/** Today at `minutes` on the clock (when the person's day starts), in ms; a time the clock skips moves on by the gap. */
export const todayAt = (now: number, minutes: number, zone = systemZone()): number =>
  atMinutes(dayOf(now, zone), minutes, zone) ?? startOfDay(dayOf(now, zone), zone) + minutes * MINUTE_MS

/** Monday 00:00 (local) of the week `offset` weeks from the one `now` is in. */
export function weekStart(now: number, offset: number, zone = systemZone()): number {
  const today = dayOf(now, zone)
  return startOfDay(addDays(today, offset * 7 - weekdayOfDay(today)), zone)
}

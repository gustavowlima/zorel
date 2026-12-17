// Agenda (spec 031): where an item sits on the calendar grid, which meeting the strip shows and how the arrows step
// through them, and the small readings the meeting dialogs need (a link's name, the typed people, the times offered).
// Pure (ported from zorel-model `agenda.rs`); the engine's items (GET /api/agenda) are the only input.
import type { AgendaItem } from "./types"
import { shiftMonth } from "./calendar"
import { addDays, atMinutes, dayOf, daysBetween, DAY_MS, minutesOf, startOfDay, weekdayOfDay, type Day } from "./time"

export { DAY_MS }
/** The shortest a block is drawn, in minutes (a 5-minute call still has to be readable and pressable). */
export const MIN_SPAN = 30
/** The time pickers' step, in minutes. */
export const STEP = 15

/** What the grid shows: one day (Hoje), the week (kept in the preferences) or the month. */
type Span = "day" | "week" | "month"
export const SPAN_DAYS: Record<Exclude<Span, "month">, number> = { day: 1, week: 7 }

/**
 * The first midnight shown: `offset` spans from now (a week starts on Monday; a month on its first day, which the
 * month view lays out from itself).
 */
export function windowStart(span: Span, offset: number, now: number, zone?: string): number {
  const today = dayOf(now, zone)
  const first: Record<Span, () => Day> = {
    day: () => addDays(today, offset),
    week: () => addDays(today, offset * 7 - weekdayOfDay(today)),
    month: () => shiftMonth(today, offset)
  }
  return startOfDay(first[span](), zone)
}

/** The first day of the month after the one `day` is in. */
export const monthEnd = (day: Day): Day => shiftMonth(day, 1)

/** Where an item sits: its day (0 = the first shown), the minutes after midnight it starts and how many it covers. */
export interface Placed {
  day: number
  minutes: number
  span: number
}

/**
 * The item's place among `days` days from `from`; null when it starts outside them. A block is at least `MIN_SPAN` long
 * and ends with its day (one that runs past midnight is cut there). Days are counted on the calendar, not as 24 hours,
 * so a week with a time change keeps every block on its day.
 */
export function place(item: { start: number; end: number }, from: number, days: number, zone?: string): Placed | null {
  const day = daysBetween(dayOf(from, zone), dayOf(item.start, zone))
  if (day < 0 || day >= days) return null
  const minutes = minutesOf(item.start, zone)
  const span = Math.min(Math.max((item.end - item.start) / 60_000, MIN_SPAN), 24 * 60 - minutes)
  return { day, minutes, span }
}

/**
 * Blocks that overlap cascade, like a calendar: each takes the first lane free among the earlier ones it overlaps.
 * `spans`: [start, end] of each block in the same unit; the answer is each block's lane, in the same order.
 */
export function lanes(spans: readonly (readonly [number, number])[]): number[] {
  const order = spans.map((_, i) => i).sort((a, b) => spans[a]![0] - spans[b]![0])
  const out: number[] = spans.map(() => 0)
  order.forEach((i, k) => {
    const busy = order
      .slice(0, k)
      .filter((j) => spans[j]![1] > spans[i]![0])
      .map((j) => out[j]!)
    let lane = 0
    while (busy.includes(lane)) lane++
    out[i] = lane
  })
  return out
}

/** The meetings among the items, earliest first. */
export const meetings = (items: readonly AgendaItem[]): AgendaItem[] =>
  items.filter((i) => i.kind === "meeting").sort((a, b) => a.start - b.start)

/** The meeting the strip opens on: the first that has not ended; when all have, the last. Null with no meetings. */
export function current(list: readonly { end: number }[], now: number): number | null {
  const at = list.findIndex((m) => m.end > now)
  return at >= 0 ? at : list.length > 0 ? list.length - 1 : null
}

/** The arrows: `at` moved by `delta` meetings, kept inside the list. */
export const step = (at: number, len: number, delta: number): number => Math.min(Math.max(at + delta, 0), Math.max(len - 1, 0))

/** How far a meeting is from now, as the strip words it: running, within a day (the ms left), or said by its day. */
export type Until = { kind: "now" } | { kind: "in"; ms: number } | { kind: "on" }

export function until(item: { start: number; end: number }, now: number): Until {
  if (item.start <= now && item.end > now) return { kind: "now" }
  if (item.start > now && item.start - now < DAY_MS) return { kind: "in", ms: item.start - now }
  return { kind: "on" }
}

const KNOWN_LINKS: readonly [string, string][] = [
  ["meet.google.com", "Google Meet"],
  ["zoom.us", "Zoom"],
  ["teams.microsoft.com", "Microsoft Teams"],
  ["teams.live.com", "Microsoft Teams"]
]

/** A call link's name: the well-known services by name, any other by its host. */
export function linkName(link: string): string {
  const rest = link.includes("://") ? link.slice(link.indexOf("://") + 3) : link
  const host = (rest.split(/[/?#]/)[0] ?? rest).replace(/^www\./, "")
  return KNOWN_LINKS.find(([known]) => host === known || host.endsWith(`.${known}`))?.[1] ?? host
}

/** What the link opens: a bare address gets https, as a browser's address bar does. */
export const linkUrl = (link: string): string => (link.includes("://") ? link : `https://${link}`)

/** Whether a link may be opened: only http(s) (the engine stores whatever the calendar holds). */
export const isOpenable = (link: string): boolean => /^https?:\/\//i.test(linkUrl(link))

/** An invitee's answer worth saying (`declined`, `tentative`); the usual ones say nothing. */
export const answerKey = (answer: string): "declined" | "tentative" | null =>
  answer === "declined" || answer === "tentative" ? answer : null

/** The e-mail addresses typed in the people field: split at commas, semicolons and spaces, no repeats. */
export function peopleOf(text: string): string[] {
  const out: string[] = []
  for (const word of text.split(/[,; \n]/).map((w) => w.trim()).filter(Boolean)) {
    if (!out.some((o) => o.toLowerCase() === word.toLowerCase())) out.push(word)
  }
  return out
}

/** The times a picker offers: every `STEP` minutes, plus `current` when it is not on the step (a meeting at 10:10). */
export function timeOptions(current?: number | null): number[] {
  const out = Array.from({ length: (24 * 60) / STEP }, (_, i) => i * STEP)
  if (current != null && current < 24 * 60 && !out.includes(current)) out.push(current)
  return out.sort((a, b) => a - b)
}

/** The instant `minutes` after midnight on `day`, local time; null when the clock skips it. */
export const at = (day: Day, minutes: number, zone?: string): number | null => atMinutes(day, minutes, zone)

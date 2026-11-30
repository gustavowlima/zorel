import { expect, test } from "vitest"
import { answerKey, current, DAY_MS, isOpenable, lanes, linkName, linkUrl, meetings, MIN_SPAN, peopleOf, place, step, timeOptions, until, windowStart } from "./rules"
import { earliestIn, minutesOf, weekStart } from "./time"
import type { AgendaItem } from "./types"

const item = (kind: "meeting" | "routine", start: number, end: number): AgendaItem => ({ id: `${kind}${start}`, kind, title: "T", start, end })
const HOUR = 3_600_000
const ZONES = ["UTC", "America/Sao_Paulo", "Europe/Lisbon"]
const NOW = Date.UTC(2026, 10, 12, 15) // a Thursday

// Every zone: the grid does not depend on the computer's clock.
for (const zone of ZONES) {
  const monday = () => weekStart(NOW, 0, zone)

  test(`an item lands on its day with its length (${zone})`, () => {
    const from = monday()
    // Wednesday around noon, 45 minutes.
    const start = earliestIn({ year: 2026, month: 11, day: 11, hour: 12, minute: 0 }, zone)!
    const p = place(item("meeting", start, start + 45 * 60_000), from, 7, zone)!
    expect([p.day, p.span]).toEqual([2, 45])
    expect(p.minutes).toBe(minutesOf(start, zone))
  })

  test(`a short item gets the minimum and one outside the days none (${zone})`, () => {
    const from = monday()
    const start = from + 12 * HOUR
    expect(place(item("routine", start, start), from, 7, zone)?.span).toBe(MIN_SPAN)
    expect(place(item("meeting", from - 1, from + 1), from, 7, zone), "before the first day").toBeNull()
    expect(place(item("meeting", from + 7 * DAY_MS + HOUR, from + 8 * DAY_MS), from, 7, zone)).toBeNull()
    // Hoje: one day, so the second day is outside it.
    expect(place(item("meeting", from + DAY_MS + HOUR, from + DAY_MS + 2 * HOUR), from, 1, zone)).toBeNull()
  })

  test(`a block that runs past midnight ends with its day (${zone})`, () => {
    const from = monday()
    const start = from + 22 * HOUR
    const p = place(item("meeting", start, start + 6 * HOUR), from, 7, zone)!
    expect(p.span).toBe(24 * 60 - p.minutes)
  })
}

test("a week with a time change keeps every block on its calendar day", () => {
  // Lisbon springs forward on Sunday 29 March 2026: Monday 30th's 00:30 is 23 hours after the week's Sunday midnight.
  const zone = "Europe/Lisbon"
  const from = weekStart(Date.UTC(2026, 2, 25, 12), 0, zone) // Monday 23 March
  const sunday = earliestIn({ year: 2026, month: 3, day: 29, hour: 23, minute: 30 }, zone)!
  const monday = earliestIn({ year: 2026, month: 3, day: 30, hour: 0, minute: 30 }, zone)!
  expect(place(item("meeting", sunday, sunday + HOUR), from, 14, zone)?.day).toBe(6)
  expect(place(item("meeting", monday, monday + HOUR), from, 14, zone)?.day).toBe(7)
})

test("the window starts at the first midnight shown", () => {
  expect(new Date(windowStart("week", 0, NOW, "UTC")).toISOString()).toBe("2026-11-09T00:00:00.000Z")
  expect(new Date(windowStart("week", 1, NOW, "UTC")).toISOString()).toBe("2026-11-16T00:00:00.000Z")
  expect(new Date(windowStart("day", 0, NOW, "UTC")).toISOString()).toBe("2026-11-12T00:00:00.000Z")
  expect(new Date(windowStart("day", -2, NOW, "UTC")).toISOString()).toBe("2026-11-10T00:00:00.000Z")
  expect(new Date(windowStart("month", 0, NOW, "UTC")).toISOString()).toBe("2026-11-01T00:00:00.000Z")
  expect(new Date(windowStart("month", 2, NOW, "UTC")).toISOString()).toBe("2027-01-01T00:00:00.000Z")
})

test("the strip opens on the next meeting and the arrows stay inside the list", () => {
  const now = 1_000_000_000_000
  const all = [
    item("routine", now + 0.5 * HOUR, now + HOUR),
    item("meeting", now + 3 * HOUR, now + 4 * HOUR),
    item("meeting", now - 2 * HOUR, now - HOUR),
    item("meeting", now - 0.5 * HOUR, now + 0.5 * HOUR)
  ]
  const ms = meetings(all)
  expect(ms, "routines are not meetings").toHaveLength(3)
  expect(ms.every((m, i) => i === 0 || ms[i - 1]!.start <= m.start), "earliest first").toBe(true)
  expect(current(ms, now), "the one running now is the first that has not ended").toBe(1)
  expect(current(ms, now + 10 * HOUR), "all over: the last").toBe(2)
  expect(current([], now)).toBeNull()
  expect([step(1, 3, 1), step(2, 3, 1), step(0, 3, -1), step(1, 3, -1)]).toEqual([2, 2, 0, 0])
  expect(step(0, 0, 1)).toBe(0)
})

test("overlapping blocks cascade and apart ones start over", () => {
  // 09:00-10:00, 09:30-10:30, 09:45-10:00, 12:00-13:00 (minutes after midnight, given out of order).
  expect(lanes([[570, 630], [540, 600], [12 * 60, 13 * 60], [585, 600]])).toEqual([1, 0, 0, 2])
})

test("until says now, soon or by day", () => {
  const now = 1_000_000_000_000
  const m = (a: number, b: number) => item("meeting", now + a, now + b)
  expect(until(m(-1, 1), now)).toEqual({ kind: "now" })
  expect(until(m(1_800_000, 2_000_000), now)).toEqual({ kind: "in", ms: 1_800_000 })
  expect(until(m(2 * DAY_MS, 2 * DAY_MS + 1), now)).toEqual({ kind: "on" })
  expect(until(m(-2000, -1000), now), "over").toEqual({ kind: "on" })
})

test("a link is named by its service or its host", () => {
  expect(linkName("https://meet.google.com/xpa-qmtz-kfd")).toBe("Google Meet")
  expect(linkName("https://us02web.zoom.us/j/123?pwd=x")).toBe("Zoom")
  expect(linkName("https://www.example.com/room")).toBe("example.com")
  expect(linkName("meet.google.com/abc")).toBe("Google Meet")
  expect(linkUrl("meet.google.com/abc")).toBe("https://meet.google.com/abc")
  expect(linkUrl("https://a.b/c")).toBe("https://a.b/c")
})

test("only an http(s) link opens", () => {
  expect(isOpenable("meet.google.com/abc")).toBe(true)
  expect(isOpenable("https://zoom.us/j/1")).toBe(true)
  expect(isOpenable("ftp://files.example.com")).toBe(false)
  expect(isOpenable("file:///etc/passwd")).toBe(false)
})

test("an invitee's answer is said only when it matters", () => {
  expect([answerKey("declined"), answerKey("tentative"), answerKey("accepted")]).toEqual(["declined", "tentative", null])
})

test("typed people split on separators without repeats", () => {
  expect(peopleOf("rui@x.com, ana@x.com;RUI@x.com  mb@x.com\n")).toEqual(["rui@x.com", "ana@x.com", "mb@x.com"])
  expect(peopleOf("  , ")).toEqual([])
})

test("the time picker offers the step and keeps an off-step time", () => {
  expect(timeOptions(null)).toHaveLength(96)
  const withOff = timeOptions(10 * 60 + 10)
  expect(withOff).toHaveLength(97)
  expect(withOff.every((m, i) => i === 0 || withOff[i - 1]! < m)).toBe(true)
  expect(timeOptions(600), "on the step: nothing added").toHaveLength(96)
})

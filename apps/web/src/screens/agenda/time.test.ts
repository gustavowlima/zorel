import { describe, expect, test } from "vitest"
import { addDays, atMinutes, dayOf, daysBetween, earliestIn, minutesOf, parseDay, startOfDay, todayAt, weekStart, weekdayIndex } from "./time"

const SP = "America/Sao_Paulo"
const LISBON = "Europe/Lisbon"
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().replace(".000Z", "Z"))
const civil = (year: number, month: number, day: number, hour: number, minute: number) => ({ year, month, day, hour, minute })

// Brazil's clocks jumped from 00:00 to 01:00 on 4 November 2018 and went back at midnight on 18 February 2018.
test("a skipped local time has no instant and a repeated one takes the earlier", () => {
  expect(earliestIn(civil(2018, 11, 4, 0, 0), SP), "midnight never comes that day").toBeNull()
  expect(earliestIn(civil(2018, 11, 4, 0, 30), SP)).toBeNull()
  expect(iso(earliestIn(civil(2018, 11, 4, 1, 30), SP))).toBe("2018-11-04T03:30:00Z")
  expect(iso(earliestIn(civil(2018, 2, 17, 23, 30), SP)), "the first 23:30 is still on summer time").toBe("2018-02-18T01:30:00Z")

  // The clocks spring forward at 01:00 UTC on 29 March 2026, so 01:30 that day never comes.
  expect(earliestIn(civil(2026, 3, 29, 1, 30), LISBON)).toBeNull()
  expect(iso(earliestIn(civil(2026, 3, 29, 2, 30), LISBON))).toBe("2026-03-29T01:30:00Z")
  // They fall back at 01:00 UTC on 25 October 2026: 01:30 comes twice, and the first is on summer time.
  expect(iso(earliestIn(civil(2026, 10, 25, 1, 30), LISBON))).toBe("2026-10-25T00:30:00Z")
})

describe("civil days", () => {
  test("they add, count and name the weekday", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02")
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2)
    expect(daysBetween("2026-12-02", "2026-11-30")).toBe(-2)
    expect(parseDay("2026-02-31")).toBeNull()
    expect(parseDay("2026-2-3")).toBeNull()
  })

  test("an instant is read on the clock of the zone", () => {
    const at = Date.UTC(2026, 10, 12, 2, 30) // 02:30 UTC
    expect(dayOf(at, "UTC")).toBe("2026-11-12")
    expect(dayOf(at, SP)).toBe("2026-11-11") // 23:30 the day before
    expect(minutesOf(at, SP)).toBe(23 * 60 + 30)
    expect(weekdayIndex(at, "UTC")).toBe(3) // Thursday
    expect(weekdayIndex(at, SP)).toBe(2)
  })
})

describe("the week and the day start", () => {
  test("a week starts on Monday 00:00 local, any offset", () => {
    const thursday = earliestIn(civil(2026, 11, 12, 15, 0), "UTC")!
    expect(iso(weekStart(thursday, 0, "UTC"))).toBe("2026-11-09T00:00:00Z")
    expect(iso(weekStart(thursday, 1, "UTC"))).toBe("2026-11-16T00:00:00Z")
    expect(iso(weekStart(thursday, -1, "UTC"))).toBe("2026-11-02T00:00:00Z")
    expect(weekStart(Date.UTC(2026, 10, 9, 0, 0), 0, "UTC")).toBe(Date.UTC(2026, 10, 9))
  })

  test("a week across a time change still starts at local midnight", () => {
    // Lisbon springs forward on 29 March 2026 (a Sunday): the next Monday's midnight is on summer time.
    const monday = weekStart(earliestIn(civil(2026, 3, 30, 12, 0), LISBON)!, 0, LISBON)
    expect(iso(monday)).toBe("2026-03-29T23:00:00Z")
    expect(minutesOf(monday, LISBON)).toBe(0)
    expect(iso(weekStart(earliestIn(civil(2026, 3, 25, 12, 0), LISBON)!, 0, LISBON))).toBe("2026-03-23T00:00:00Z")
  })

  test("the day start takes the first time that exists when the clock skips midnight", () => {
    expect(iso(startOfDay("2018-11-04", SP))).toBe("2018-11-04T03:00:00Z") // 01:00 local
    expect(iso(startOfDay("2018-11-03", SP))).toBe("2018-11-03T03:00:00Z")
  })

  test("today at a time is that time on the clock", () => {
    const now = earliestIn(civil(2026, 11, 12, 15, 0), "UTC")!
    expect(iso(todayAt(now, 9 * 60, "UTC"))).toBe("2026-11-12T09:00:00Z")
    const changed = Date.UTC(2026, 2, 29, 15) // Lisbon's clocks went forward at 01:00 that day
    expect(iso(todayAt(changed, 9 * 60, LISBON)), "09:00, not 10:00").toBe("2026-03-29T08:00:00Z")
    expect(iso(todayAt(changed, 90, LISBON)), "01:30 is skipped").toBe("2026-03-29T01:30:00Z")
    expect(iso(atMinutes("2026-11-12", 9 * 60 + 30, "UTC"))).toBe("2026-11-12T09:30:00Z")
    expect(atMinutes("2026-03-29", 90, LISBON), "01:30 is skipped").toBeNull()
  })
})

import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test } from "vitest"
import { clock, date, dayMonth, daySpan, dayTimes, hm, monthTitle, time, weekdayAbbr, weekdayDate, weekdayName, weekdayShort } from "./format"
import { earliestIn } from "./time"

const Z = "America/Sao_Paulo"
const at = (y: number, m: number, d: number, h: number, min: number) => earliestIn({ year: y, month: m, day: d, hour: h, minute: min }, Z)!
// Newer ICU writes a narrow no-break space before AM/PM: compare on plain spaces.
const plain = (text: string) => text.replace(/\s/g, " ")
afterEach(() => setLocale("en"))

// The Rust tests pinned each form to what Intl prints; here Intl prints them, so these pin the forms the app words.
test("dates and times read as the catalog's languages write them", () => {
  setLocale("en")
  expect(plain(date(at(2025, 3, 4, 9, 0), Z))).toBe("Mar 4, 2025")
  expect(weekdayDate(at(2026, 11, 12, 9, 0), Z)).toBe("Thursday, November 12")
  expect(dayMonth(at(2026, 3, 4, 14, 30), Z)).toBe("Mar 4")
  expect(plain(clock(at(2026, 3, 4, 14, 30), Z))).toBe("02:30 PM")
  expect(plain(time(at(2026, 3, 4, 14, 30), at(2026, 3, 5, 9, 0), Z))).toBe("Mar 4 at 02:30 PM")
  expect(plain(time(at(2026, 3, 4, 14, 30), at(2026, 3, 4, 9, 0), Z)), "the same day says only the time").toBe("02:30 PM")

  setLocale("pt-BR")
  expect(date(at(2025, 3, 4, 9, 0), Z)).toBe("4 de mar. de 2025")
  expect(weekdayDate(at(2026, 11, 12, 9, 0), Z)).toBe("quinta-feira, 12 de novembro")
  expect(dayMonth(at(2026, 3, 4, 14, 30), Z)).toBe("4 de mar.")
  expect(clock(at(2026, 3, 4, 14, 30), Z)).toBe("14:30")
  expect(time(at(2026, 3, 4, 14, 30), at(2026, 3, 5, 9, 0), Z)).toBe("4 de mar., 14:30")
})

test("the time of day is the zone's, not the computer's", () => {
  setLocale("pt-BR")
  expect(clock(Date.UTC(2026, 10, 12, 17, 0), "UTC")).toBe("17:00")
  expect(clock(Date.UTC(2026, 10, 12, 17, 0), Z)).toBe("14:00")
})

test("a span of days reads short with its year once", () => {
  setLocale("pt-BR")
  expect(daySpan("2026-11-16", "2026-11-22")).toBe("16 nov – 22 nov 2026")
  expect(daySpan("2026-11-16", "2026-11-16"), "one day").toBe("16 nov 2026")
  expect(daySpan("2025-12-28", "2026-01-03"), "across a year").toBe("28 dez 2025 – 3 jan 2026")
  setLocale("en")
  expect(daySpan("2026-11-16", "2026-11-22")).toBe("Nov 16 – Nov 22, 2026")
  expect(daySpan("2025-12-28", "2026-01-03")).toBe("Dec 28, 2025 – Jan 3, 2026")
})

test("a month heading names the month and its year", () => {
  setLocale("en")
  expect(monthTitle("2026-12-01")).toBe("December 2026")
  setLocale("pt-BR")
  expect(monthTitle("2026-12-01")).toBe("dezembro de 2026")
})

test("weekday names count as cron does (0 is Sunday) and a column head is short", () => {
  setLocale("en")
  expect(weekdayName(1)).toBe("Monday")
  expect(weekdayAbbr(0)).toBe("Sun")
  expect(weekdayShort(Date.UTC(2026, 10, 12, 15), "UTC")).toEqual({ name: "Thu", number: 12 })
  setLocale("pt-BR")
  expect(weekdayName(1)).toBe("segunda-feira")
  expect(weekdayAbbr(6)).toBe("sáb")
  expect(weekdayShort(Date.UTC(2026, 10, 12, 15), "UTC")).toEqual({ name: "qui", number: 12 })
})

test("minutes are a 24-hour clock and a day offers a time every step", () => {
  expect(hm(9 * 60 + 30)).toBe("09:30")
  expect(dayTimes(15)).toHaveLength(96)
  expect(dayTimes(15)[1]).toBe("00:15")
})

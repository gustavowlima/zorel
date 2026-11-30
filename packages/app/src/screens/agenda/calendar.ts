// The month grid the date picker draws (the used part of zorel-model `calendar.rs`). Pure. A day is "YYYY-MM-DD" (see time.ts).
import { addDays, dayOfParts, parseDay, weekdayOfDay, type Day } from "./time"

/** One week of the grid: seven days from Monday; null where the day falls outside the month. */
export type Week = (Day | null)[]

/** The first day of the month `day` falls in. */
export const monthStart = (day: Day): Day => {
  const { year, month } = parseDay(day)!
  return dayOfParts(year, month, 1)
}

/** The first day of the month `months` away from the one `start` falls in (back when negative). */
export function shiftMonth(start: Day, months: number): Day {
  const { year, month } = parseDay(start)!
  const index = year * 12 + (month - 1) + months
  return dayOfParts(Math.floor(index / 12), (((index % 12) + 12) % 12) + 1, 1)
}

/** The weeks of the month `start` falls in, the rows of the grid, Monday first. */
export function weeks(start: Day): Week[] {
  const first = monthStart(start)
  const { month } = parseDay(first)!
  const cells: (Day | null)[] = Array.from({ length: weekdayOfDay(first) }, () => null)
  for (let day = first; parseDay(day)!.month === month; day = addDays(day, 1)) cells.push(day)
  while (cells.length % 7 !== 0) cells.push(null)
  const rows: Week[] = []
  for (let at = 0; at < cells.length; at += 7) rows.push(cells.slice(at, at + 7))
  return rows
}

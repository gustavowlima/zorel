export type ActivityMode = "daily" | "weekly" | "cumulative"
export const ACTIVITY_MODES: readonly ActivityMode[] = ["daily", "weekly", "cumulative"]

export interface ActivityDay { day: number; tokens: number }
/** One square of the map: the day, the number its colour stands for, and how strong the colour is (0 is empty). */
export interface ActivityCell { day: number; value: number; level: 0 | 1 | 2 | 3 | 4 }
export interface ActivityGrid {
  /** Weeks, oldest first; each has seven slots from Sunday, null where the week lies outside the range. */
  weeks: Array<Array<ActivityCell | null>>
  /** The weeks in which a month begins, for the labels above the map. */
  months: Array<{ week: number; day: number }>
}

const weekday = (day: number): number => new Date(day).getUTCDay()
const month = (day: number): number => new Date(day).getUTCMonth()

/** The quarter of the used days a value falls in (`used` in rising order): against the peak, one very busy day would leave all the others faint. */
const levelOf = (value: number, used: readonly number[]): ActivityCell["level"] =>
  value <= 0 ? 0 : (Math.ceil(((used.findLastIndex((v) => v <= value) + 1) / used.length) * 4) as ActivityCell["level"])

/**
 * The map of consecutive UTC days (the last is today). Daily colours each day by its tokens; weekly colours a whole week by
 * its total; cumulative colours each day by everything used up to it. The colours split what was used in four equal parts.
 */
export function activityGrid(days: readonly ActivityDay[], mode: ActivityMode): ActivityGrid {
  if (days.length === 0) return { weeks: [], months: [] }
  const lead = weekday(days[0]!.day)
  const slots: Array<ActivityDay | null> = [...Array.from({ length: lead }, () => null), ...days]
  while (slots.length % 7 !== 0) slots.push(null)

  const columns = Array.from({ length: slots.length / 7 }, (_, week) => slots.slice(week * 7, week * 7 + 7))
  let running = 0
  const values = columns.map((column) => {
    const weekTotal = column.reduce((sum, d) => sum + (d?.tokens ?? 0), 0)
    return column.map((d) => {
      if (!d) return null
      running += d.tokens
      return { day: d.day, value: mode === "daily" ? d.tokens : mode === "weekly" ? weekTotal : running }
    })
  })
  const used = values.flat().flatMap((c) => (c && c.value > 0 ? [c.value] : [])).sort((a, b) => a - b)
  const weeks = values.map((column) => column.map((c) => (c ? { ...c, level: levelOf(c.value, used) } : null)))

  const months: ActivityGrid["months"] = []
  let seen = -1
  weeks.forEach((column, index) => {
    const first = column.find((c) => c !== null)
    if (first && month(first.day) !== seen) {
      seen = month(first.day)
      months.push({ week: index, day: first.day })
    }
  })
  // A month whose label would sit within two weeks of the next one (a partial first week) goes unlabelled, so labels never touch.
  return { weeks, months: months.filter((m, i) => !months[i + 1] || months[i + 1]!.week - m.week >= 3) }
}


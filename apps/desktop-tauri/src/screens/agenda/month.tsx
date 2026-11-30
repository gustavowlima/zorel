// The month view: the calendar's weeks from Monday with each day's items, as many as fit and "+n". A day's number opens
// that day.
import { clock, weekdayAbbr } from "./format"
import { weeks } from "./calendar"
import { m } from "./messages"
import { dayOf, parseDay, type Day } from "./time"
import type { AgendaItem } from "./types"

/** The most items a day cell lists before "+n". */
const CELL_ITEMS = 3

/** The items of each day of the month, in time order. */
export function byDay(items: readonly AgendaItem[]): Map<Day, AgendaItem[]> {
  const out = new Map<Day, AgendaItem[]>()
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    const day = dayOf(item.start)
    out.set(day, [...(out.get(day) ?? []), item])
  }
  return out
}

interface MonthProps {
  /** Any day of the month shown. */
  month: Day
  today: Day
  items: readonly AgendaItem[]
  onPick: (item: AgendaItem) => void
  onDay: (day: Day) => void
}

export function MonthGrid({ month, today, items, onPick, onDay }: MonthProps) {
  const days = byDay(items)
  return (
    <div className="agenda-card agenda-month" role="grid" aria-label={m("grid")}>
      <div className="agenda-month-row agenda-month-head" role="row">
        {[1, 2, 3, 4, 5, 6, 0].map((cron) => (
          <span key={cron} role="columnheader">
            {weekdayAbbr(cron)}
          </span>
        ))}
      </div>
      {weeks(month).map((week, row) => (
        <div key={row} className="agenda-month-row" role="row">
          {week.map((day, at) => {
            if (!day) return <div key={at} className="agenda-month-cell agenda-month-blank" role="gridcell" />
            const list = days.get(day) ?? []
            const number = parseDay(day)!.day
            return (
              <div key={day} className="agenda-month-cell" role="gridcell" aria-current={day === today ? "date" : undefined}>
                <button type="button" className={`agenda-month-number${day === today ? " agenda-today" : ""}`} aria-label={m("openDay", { day })} onClick={() => onDay(day)}>
                  {number}
                </button>
                {list.slice(0, CELL_ITEMS).map((item) => (
                  <button key={item.id} type="button" className={`agenda-chip ${item.kind === "meeting" ? "agenda-meeting" : "agenda-routine"}`} onClick={() => onPick(item)} title={`${item.title}: ${clock(item.start)}`}>
                    {clock(item.start)} {item.title}
                  </button>
                ))}
                {list.length > CELL_ITEMS && (
                  <button type="button" className="agenda-more" onClick={() => onDay(day)}>
                    {m("more", { count: list.length - CELL_ITEMS })}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}


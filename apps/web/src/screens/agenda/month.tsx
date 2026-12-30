// The month view: the calendar's weeks from Monday with each day's items, as many as fit and "+n". A day's number opens
// that day.
import { weekdayAbbr } from "./format"
import { weeks } from "./calendar"
import { m } from "./messages"
import { dayOf, parseDay, type Day } from "./time"
import type { AgendaItem } from "./types"
import { cx, usePhone } from "@zorel/ui"
import type { OpenMeetingMenu } from "./meeting-actions"
import { CARD, DatedItem, TimedItem, TODAY } from "./grid"

/** A day of the month: a column of its items, split from the one before by a hairline. */
const CELL = "flex min-w-0 flex-col gap-1 border-l border-border p-1.5 first:border-l-0"

/** The most items a day cell lists before "+n". */
const CELL_ITEMS = 3

/** The items of each day of the month, in time order. */
export function byDay(items: readonly AgendaItem[]): Map<Day, AgendaItem[]> {
  const out = new Map<Day, AgendaItem[]>()
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    if (item.dateRange) continue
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
  onMenu: OpenMeetingMenu
  onDay: (day: Day) => void
}

export function MonthGrid({ month, today, items, onPick, onMenu, onDay }: MonthProps) {
  const phone = usePhone()
  const days = byDay(items)
  const dateItems = items.filter((item) => item.dateRange)
  return (
    // biome-ignore-start lint/a11y/useSemanticElements: a CSS grid of divs (cells span the card, items are buttons); a `table` would change the layout, so the ARIA grid roles carry the structure.
    // biome-ignore-start lint/a11y/useFocusableInteractive: the rows and cells only group the buttons inside them, which are the focusable controls.
    <div className={cx(CARD, "overflow-auto")} role="grid" aria-label={m("grid")}>
      <div className="grid flex-none grid-cols-7 border-b border-border py-2 text-center text-fg-muted" role="row">
        {[1, 2, 3, 4, 5, 6, 0].map((cron) => (
          <span key={cron} role="columnheader">
            {weekdayAbbr(cron)}
          </span>
        ))}
      </div>
      {weeks(month).map((week) => (
        <div key={week.find(Boolean)} className="grid min-h-0 flex-1 grid-cols-7 not-first:border-t not-first:border-border" role="row">
          {week.map((day, at) => {
            // biome-ignore lint/suspicious/noArrayIndexKey: an empty padding cell has no id; the week is a fixed seven slots.
            if (!day) return <div key={at} className={CELL} role="gridcell" />
            const list = [...dateItems.filter(({ dateRange }) => dateRange && dateRange.start <= day && day < dateRange.end), ...(days.get(day) ?? [])]
            const number = parseDay(day)!.day
            return (
              <div key={day} className={CELL} role="gridcell" aria-current={day === today ? "date" : undefined}>
                <button type="button" className={cx("h-(--control-h-xs) min-w-(--control-h-xs) cursor-default self-start rounded-full border-0 phone:relative phone:self-center phone:after:absolute phone:after:-inset-x-1 phone:after:-top-1 phone:after:h-16 bg-transparent px-1.5 font-[inherit] font-semibold text-[length:inherit] hover:bg-hover", day === today ? TODAY : "text-fg")} aria-label={m("openDay", { day })} onClick={() => onDay(day)}>
                  {number}
                </button>
                {/* A phone has room for a mark, not for a name: the day's button opens it. */}
                {phone ? list.length > 0 && <span className="flex gap-1 self-center" aria-hidden>{list.slice(0, 3).map((item) => <i key={item.id} className={cx("size-1.5 rounded-full", item.kind === "routine" ? "bg-fg-dim" : "bg-accent")} />)}</span> : <>
                {list.slice(0, CELL_ITEMS).map((item) => item.dateRange ? <DatedItem key={item.id} item={item} onPick={onPick} onMenu={onMenu} /> : <TimedItem key={item.id} item={item} onPick={onPick} onMenu={onMenu} />)}
                {list.length > CELL_ITEMS && (
                  <button type="button" className="cursor-default self-start border-0 bg-transparent px-1 font-[inherit] text-small text-fg-muted" onClick={() => onDay(day)}>
                    {m("more", { count: list.length - CELL_ITEMS })}
                  </button>
                )}</>}
              </div>
            )
          })}
        </div>
      ))}
    </div>
    // biome-ignore-end lint/a11y/useFocusableInteractive: see the matching start
    // biome-ignore-end lint/a11y/useSemanticElements: see the matching start
  )
}


// The calendar grid Hoje and Semana draw (the Doop week frames): the day heads, the hours column, a day's column (hour
// lines, quiet hours, the usual day start, the now line) and the blocks on it. Meetings are blue blocks; a routine's run
// is a muted block with the agent's face.
import { t } from "@zorel/i18n"
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { clock, weekdayShort } from "./format"
import * as agenda from "./rules"
import { addDays, atMinutes, dayOf, daysBetween, minutesOf, weekdayOfDay, type Day } from "./time"
import type { AgendaItem } from "./types"

export const HOUR_PX = 44
/** A routine's block: one short line. */
const ROUTINE_PX = 22
/** A meeting's block is its length, but never shorter than this. */
const MEETING_MIN_PX = 22
/** A block with this much height says its time on a second line (and a taller one, where the call is). */
const TWO_LINES_PX = 40
/** Room above the top hour line for its label when the agenda opens. */
const LABEL_ROOM = 12
const DAY_PX = 24 * HOUR_PX
/** How far each overlapping block steps right of the one under it (a calendar's cascade). */
const CASCADE_PX = 14

/** Where a time sits in a day column, kept inside the day for a block `blockPx` tall. */
export const topOf = (minutes: number, blockPx: number): number => Math.min(Math.max((minutes / 60) * HOUR_PX, 0), DAY_PX - blockPx)

interface GridProps {
  /** The first shown midnight. */
  from: number
  days: number
  items: readonly AgendaItem[]
  /** The agent's face on a routine's block. */
  face: (item: AgendaItem) => ReactNode
  /** Minutes after midnight when the person's day usually starts. */
  dayStart: number
  /** Quiet hours [from, to] in minutes; null: none. */
  quiet: readonly [number, number] | null
  now: number
  onPick: (item: AgendaItem) => void
  /** An empty half hour was pressed. */
  onSlot: (slot: { day: Day; start: number }) => void
  /** Which way the last move went (-1, 0, 1): the new days slide in from that side. */
  slide: number
  slideKey: string
}

export function Grid({ from, days, items, face, dayStart, quiet, now, onPick, onSlot, slide, slideKey }: GridProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const placed = items.flatMap((item) => {
    const at = agenda.place(item, from, days)
    return at ? [{ item, at }] : []
  })
  const fromDay = dayOf(from)
  const today = daysBetween(fromDay, dayOf(now))
  const nowMinutes = minutesOf(now)
  const todayShown = today >= 0 && today < days

  // Open on the working hours once, an hour before the day starts.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const want = Math.max(dayStart / 60 - 1, 0) * HOUR_PX
    const at = Math.min(want, Math.max(el.scrollHeight - el.clientHeight, want))
    el.scrollTop = Math.max(Math.floor((at + LABEL_ROOM) / HOUR_PX) * HOUR_PX - LABEL_ROOM, 0)
  }, [dayStart])

  const dayList = Array.from({ length: days }, (_, d) => addDays(fromDay, d))
  const slideStyle = { "--agenda-slide": `${32 * slide}px` } as CSSProperties
  return (
    <div className="agenda-card">
      <div className="agenda-head">
        <div className="agenda-hours-spacer" />
        <div className="agenda-days agenda-slide" key={`head-${slideKey}`} style={slideStyle}>
          {dayList.map((day, d) => {
            const { name, number } = weekdayShort(atMinutes(day, 12 * 60) ?? from)
            return (
              <div key={day} className={`agenda-day-head${weekdayOfDay(day) > 4 ? " agenda-weekend" : ""}`}>
                <span>{name}</span>
                <span className={`agenda-day-number${d === today ? " agenda-today" : ""}`} aria-current={d === today ? "date" : undefined}>
                  {number}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="agenda-scroll" ref={scroller} data-testid="agenda-scroll">
        <div className="agenda-body">
          <div className="agenda-hours" style={{ height: DAY_PX }}>
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => {
              const top = h * HOUR_PX - 7
              // The now label takes the place of an hour it would cover.
              if (todayShown && Math.abs(top + 7 - topOf(nowMinutes, 38)) < 14) return null
              return (
                <span key={h} className="agenda-hour" style={{ top }}>
                  {String(h).padStart(2, "0")}:00
                </span>
              )
            })}
            {todayShown && (
              <span className="agenda-now-label" style={{ top: topOf(nowMinutes, 38) - 8 }}>
                {clock(now)}
              </span>
            )}
          </div>
          <div className="agenda-cols agenda-slide" key={`cols-${slideKey}`} style={slideStyle}>
            {dayList.map((day, d) => (
              <DayColumn
                key={day}
                weekday={weekdayOfDay(day)}
                dayStart={dayStart}
                quiet={quiet}
                blocks={placed.filter((p) => p.at.day === d)}
                face={face}
                onPick={onPick}
                onSlot={(start) => onSlot({ day, start })}
                nowAt={d === today ? nowMinutes : null}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function DayColumn({
  weekday,
  dayStart,
  quiet,
  blocks,
  face,
  onPick,
  onSlot,
  nowAt
}: {
  weekday: number
  dayStart: number
  quiet: readonly [number, number] | null
  blocks: { item: AgendaItem; at: agenda.Placed }[]
  face: (item: AgendaItem) => ReactNode
  onPick: (item: AgendaItem) => void
  onSlot: (start: number) => void
  nowAt: number | null
}) {
  // The empty half hour under the pointer: a dashed placeholder with its time; pressing it starts a meeting there.
  const [ghost, setGhost] = useState<number | null>(null)
  const halfAt = (offsetY: number) => Math.min(47, Math.max(0, Math.floor((offsetY / HOUR_PX) * 2)))
  const lanes = agenda.lanes(blocks.map(({ at }) => [at.minutes, at.minutes + at.span] as const))
  const bands = quiet ? (quiet[0] < quiet[1] ? [[quiet[0], quiet[1]]] : [[quiet[0], 24 * 60], [0, quiet[1]]]).filter(([s, e]) => e! > s!) : []
  return (
    <div className={`agenda-col${weekday > 4 ? " agenda-weekend-col" : ""}${nowAt !== null ? " agenda-today-col" : ""}`} style={{ height: DAY_PX }}>
      {Array.from({ length: 24 }, (_, h) => (
        <i key={h} className="agenda-line" style={{ top: h * HOUR_PX }} />
      ))}
      {bands.map(([s, e]) => (
        <i key={s} className="agenda-quiet" style={{ top: (s! / 60) * HOUR_PX, height: ((e! - s!) / 60) * HOUR_PX }} />
      ))}
      {weekday < 5 && <i className="agenda-day-start" style={{ top: topOf(dayStart, 38) }} />}
      <div className="agenda-slots" aria-hidden onPointerMove={(e) => setGhost(halfAt(e.nativeEvent.offsetY))} onPointerLeave={() => setGhost(null)} onClick={(e) => onSlot(halfAt(e.nativeEvent.offsetY) * 30)} />
      {ghost !== null && (
        <i className="agenda-ghost" aria-hidden style={{ transform: `translateY(${(ghost * HOUR_PX) / 2}px)` }}>
          <span>{clock30(ghost * 30)}</span>
        </i>
      )}
      {blocks.map(({ item, at }, i) => {
        const meeting = item.kind === "meeting"
        const height = meeting ? Math.max((at.span / 60) * HOUR_PX - 2, MEETING_MIN_PX) : ROUTINE_PX
        const times = `${clock(item.start)} – ${clock(item.end)}`
        const lead = meeting && height < TWO_LINES_PX ? `${item.title} · ${clock(item.start)}` : item.title
        return (
          <button
            key={item.id}
            type="button"
            className={`agenda-block ${meeting ? "agenda-meeting" : "agenda-routine"}`}
            style={{ top: topOf(at.minutes, height), height, left: 4 + lanes[i]! * CASCADE_PX, right: 4 }}
            aria-label={`${item.title}: ${times}`}
            title={`${item.title}: ${times}`}
            data-testid={`agenda-block-${item.id}`}
            onClick={() => onPick(item)}
          >
            <span className="agenda-block-title">
              {!meeting && face(item)}
              <span>{lead}</span>
            </span>
            {meeting && height >= TWO_LINES_PX && <span className="agenda-block-sub">{times}</span>}
            {meeting && height >= TWO_LINES_PX + 18 && item.link && <span className="agenda-block-sub">{agenda.linkName(item.link)}</span>}
          </button>
        )
      })}
      {nowAt !== null && <i className="agenda-now-line" style={{ top: topOf(nowAt, 38) - 1 }} aria-hidden />}
    </div>
  )
}

const clock30 = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

/** What the colours mean, under the grid. */
export function Legend({ routines }: { routines: boolean }) {
  return (
    <div className="agenda-legend">
      <span>
        <i className="agenda-swatch agenda-swatch-meeting" />
        {t("agenda.legend.meeting")}
      </span>
      {routines && (
        <span>
          <i className="agenda-swatch agenda-swatch-routine" />
          {t("agenda.legend.routine")}
        </span>
      )}
      <span>
        <i className="agenda-swatch agenda-swatch-now" />
        {t("agenda.legend.now")}
      </span>
    </div>
  )
}

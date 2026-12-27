// The calendar grid Hoje and Semana draw (the Doop week frames): the day heads, the hours column, a day's column (hour
// lines, quiet hours, the usual day start, the now line) and the blocks on it. Meetings are blue blocks; a routine's run
// is a muted block with the agent's face.
import { t } from "@zorel/i18n"
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { meetingItemEvents, type OpenMeetingMenu } from "./meeting-actions"
import { m } from "./messages"
import { clock, weekdayShort } from "./format"
import * as agenda from "./rules"
import { addDays, atMinutes, dayOf, daysBetween, minutesOf, weekdayOfDay, type Day } from "./time"
import type { AgendaItem } from "./types"
import { cx } from "@zorel/ui"
import { SlotGhost } from "../slot-ghost"
import "../motion.css"

export const HOUR_PX = 44
const HOURS = Array.from({ length: 24 }, (_, h) => h)
/** A routine's block: one short line. */
const ROUTINE_PX = 22
/** A meeting's block is its length, but never shorter than this. */
const MEETING_MIN_PX = 22
/** A block with this much height says its time on a second line (and a taller one, where the call is). */
const TWO_LINES_PX = 40
/** Room above the top hour line for its label when the agenda opens. */
const LABEL_ROOM = 12
const DAY_PX = 24 * HOUR_PX

/** The card the grid (and the month) sit in. */
export const CARD = "flex min-h-0 flex-1 flex-col overflow-hidden rounded-card border border-border bg-surface"
/** The week sliding in from the side it moved to (`--slide`, set where the move is known). */
const SLIDE = "animate-[slide-in_220ms_ease-out] motion-reduce:animate-none"
/** Today's number in the head, and in the month. */
export const TODAY = "min-w-6 bg-accent text-on-accent"
/** A meeting is blue, a routine run muted: the look of its block and of its chip in the month. */
export const KIND: Record<AgendaItem["kind"], string> = {
  meeting: "border-accent-line bg-accent-soft text-accent-text",
  routine: "border-border bg-hover text-fg-muted",
  googleTask: "border-border-strong bg-hover text-fg"
}
const BLOCK = "absolute z-2 flex cursor-default flex-col gap-px overflow-hidden rounded-item border-0 px-2 py-0.75 text-left [font:inherit] transition-[filter] duration-(--dur-fast) hover:brightness-125 motion-reduce:transition-none"
const SUB = "truncate text-label leading-3.5 tabular-nums opacity-80"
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
  onMenu: OpenMeetingMenu
  /** An empty half hour was pressed. */
  onSlot: (slot: { day: Day; start: number }) => void
  /** Which way the last move went (-1, 0, 1): the new days slide in from that side. */
  slide: number
  slideKey: string
}

export function DatedItem({ item, onPick, onMenu }: { item: AgendaItem; onPick: (item: AgendaItem) => void; onMenu: OpenMeetingMenu }) {
  return (
    <button {...meetingItemEvents(item, onPick, onMenu)} type="button" className={cx("flex min-w-0 items-center gap-1 rounded-tag border px-1.5 py-0.5 text-left text-label hover:border-fg-muted", KIND[item.kind])} title={item.title}>
      <span className="truncate">{item.title}</span>
    </button>
  )
}

export function Grid({ from, days, items, face, dayStart, quiet, now, onPick, onMenu, onSlot, slide, slideKey }: GridProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const placed = items.flatMap((item) => {
    if (item.dateRange) return []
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
  const dateItems = dayList.map((day) => items.filter((item) => item.dateRange && item.dateRange.start <= day && day < item.dateRange.end))
  const slideStyle = { "--slide": `${32 * slide}px` } as CSSProperties
  return (
    <div className={CARD}>
      {/* The head's hairline stops short of the card's edges. */}
      <div className="relative flex h-11 flex-none phone:h-13 after:absolute after:inset-x-3.5 after:bottom-0 after:h-px after:bg-border">
        <div className="w-12 flex-none" />
        <div className={cx("flex min-w-0 flex-1", SLIDE)} key={`head-${slideKey}`} style={slideStyle}>
          {dayList.map((day, d) => {
            const { name, number } = weekdayShort(atMinutes(day, 12 * 60) ?? from)
            return (
              <div key={day} className={cx("flex flex-1 items-center justify-center gap-1 text-small-sm text-fg-muted phone:flex-col phone:gap-0 phone:text-label", d === today && "text-fg")}>
                <span>{name}</span>
                <span className={cx("inline-flex h-6 items-center justify-center rounded-full text-body font-semibold text-fg-secondary tabular-nums", d === today && TODAY)} aria-current={d === today ? "date" : undefined}>
                  {number}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      {dateItems.some((column) => column.length > 0) && (
        <fieldset className="m-0 flex max-h-32 min-w-0 flex-none overflow-y-auto border-0 border-b border-border p-0" aria-label={m("allDay")}>
          <div className="w-12 flex-none" />
          {dateItems.map((column, index) => (
            <div key={dayList[index]} className="flex min-w-0 flex-1 flex-col gap-1 border-l border-border p-1">
              {column.map((item) => <DatedItem item={item} key={item.id} onPick={onPick} onMenu={onMenu} />)}
            </div>
          ))}
        </fieldset>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto" ref={scroller} data-testid="agenda-scroll">
        <div className="flex">
          <div className="relative w-12 flex-none" style={{ height: DAY_PX }}>
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => {
              const top = h * HOUR_PX - 7
              // The now label takes the place of an hour it would cover.
              if (todayShown && Math.abs(top + 7 - topOf(nowMinutes, 38)) < 14) return null
              return (
                <span key={h} className="absolute right-2 text-label text-fg-dim tabular-nums" style={{ top }}>
                  {String(h).padStart(2, "0")}:00
                </span>
              )
            })}
            {todayShown && (
              <span className="absolute right-1 rounded-tag bg-danger px-1 text-label font-semibold text-frame" style={{ top: topOf(nowMinutes, 38) - 8 }}>
                {clock(now)}
              </span>
            )}
          </div>
          <div className={cx("flex min-w-0 flex-1", SLIDE)} key={`cols-${slideKey}`} style={slideStyle}>
            {dayList.map((day, d) => (
              <DayColumn
                key={day}
                weekday={weekdayOfDay(day)}
                dayStart={dayStart}
                quiet={quiet}
                blocks={placed.filter((p) => p.at.day === d)}
                face={face}
                onPick={onPick}
                onMenu={onMenu}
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
  onMenu,
  onSlot,
  nowAt
}: {
  weekday: number
  dayStart: number
  quiet: readonly [number, number] | null
  blocks: { item: AgendaItem; at: agenda.Placed }[]
  face: (item: AgendaItem) => ReactNode
  onPick: (item: AgendaItem) => void
  onMenu: OpenMeetingMenu
  onSlot: (start: number) => void
  nowAt: number | null
}) {
  // The empty half hour under the pointer: a dashed placeholder with its time; pressing it starts a meeting there.
  const [ghost, setGhost] = useState<number | null>(null)
  const halfAt = (offsetY: number) => Math.min(47, Math.max(0, Math.floor((offsetY / HOUR_PX) * 2)))
  const lanes = agenda.lanes(blocks.map(({ at }) => [at.minutes, at.minutes + at.span] as const))
  const bands = quiet ? (quiet[0] < quiet[1] ? [[quiet[0], quiet[1]]] : [[quiet[0], 24 * 60], [0, quiet[1]]]).filter(([s, e]) => e! > s!) : []
  return (
    <div className="relative min-w-0 flex-1 border-l border-border" style={{ height: DAY_PX }}>
      {HOURS.map((h) => (
        <i key={h} className="absolute inset-x-0 -mt-px h-px bg-border" style={{ top: h * HOUR_PX }} />
      ))}
      {bands.map(([s, e]) => (
        <i key={s} className="absolute inset-x-0 bg-canvas/60" style={{ top: (s! / 60) * HOUR_PX, height: ((e! - s!) / 60) * HOUR_PX }} />
      ))}
      {weekday < 5 && <i className="absolute inset-x-0 h-0 border-t border-dashed border-border-strong" style={{ top: topOf(dayStart, 38) }} />}
      <div className="absolute inset-0 cursor-default" aria-hidden onPointerMove={(e) => setGhost(halfAt(e.nativeEvent.offsetY))} onPointerLeave={() => setGhost(null)} onClick={(e) => onSlot(halfAt(e.nativeEvent.offsetY) * 30)} />
      {ghost !== null && (
        <SlotGhost style={{ transform: `translateY(${(ghost * HOUR_PX) / 2}px)` }}>
          <span>{clock30(ghost * 30)}</span>
        </SlotGhost>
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
            className={cx(BLOCK, KIND[item.kind], !meeting && "justify-center", meeting && height >= TWO_LINES_PX && "pt-1.25")}
            style={{ top: topOf(at.minutes, height), height, left: 4 + lanes[i]! * CASCADE_PX, right: 4 }}
            aria-label={`${item.title}: ${times}`}
            title={`${item.title}: ${times}`}
            data-testid={`agenda-block-${item.id}`}
            {...meetingItemEvents(item, onPick, onMenu)}
          >
            <span className={cx("flex min-w-0 items-center gap-1.5 text-label leading-3.75 font-semibold whitespace-nowrap", !meeting && "font-medium")}>
              {!meeting && face(item)}
              <span className="truncate">{lead}</span>
            </span>
            {meeting && height >= TWO_LINES_PX && <span className={SUB}>{times}</span>}
            {meeting && height >= TWO_LINES_PX + 18 && item.link && <span className={SUB}>{agenda.linkName(item.link)}</span>}
          </button>
        )
      })}
      {nowAt !== null && <i className="pointer-events-none absolute inset-x-0 z-3 h-0.5 bg-danger before:absolute before:-top-0.75 before:-left-1 before:size-2 before:rounded-full before:bg-danger" style={{ top: topOf(nowAt, 38) - 1 }} aria-hidden />}
    </div>
  )
}

const clock30 = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

function Key({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className={cx("inline-block w-3.5", swatch)} />
      {children}
    </span>
  )
}

/** What the colours mean, under the grid. */
export function Legend({ routines }: { routines: boolean }) {
  return (
    <div className="flex flex-none flex-wrap items-center gap-4.5 px-1 text-small-sm text-fg-muted">
      <Key swatch="h-2.5 rounded-[calc(var(--radius-tag)/2)] bg-accent-soft">{t("agenda.legend.meeting")}</Key>
      {routines && <Key swatch="h-2.5 rounded-[calc(var(--radius-tag)/2)] bg-hover">{t("agenda.legend.routine")}</Key>}
      <Key swatch="h-0.5 bg-danger">{t("agenda.legend.now")}</Key>
    </div>
  )
}

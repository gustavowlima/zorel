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
import { cx, Popover } from "@zorel/ui"
import { Button as AriaButton } from "react-aria-components"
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
/** A narrow block with this much height can give its title two lines above the time. */
const WRAP_PX = 52
/** Room above the top hour line for its label when the agenda opens. */
const LABEL_ROOM = 12
const DAY_PX = 24 * HOUR_PX

/** The card the grid (and the month) sit in. */
export const CARD = "flex min-h-0 flex-1 flex-col overflow-hidden phone:rounded-card phone:border phone:border-border phone:bg-surface"
/** The week sliding in from the side it moved to (`--slide`, set where the move is known). */
const SLIDE = "animate-[slide-in_220ms_ease-out] motion-reduce:animate-none"
/** Today, in the head and in the month: the blue number alone marks it. */
export const TODAY = "text-accent-text"
/** A meeting is blue, a routine run muted: the look of its block and of its chip in the month. */
export const KIND: Record<AgendaItem["kind"], string> = {
  meeting: "border-transparent bg-accent-soft text-fg",
  routine: "border-transparent bg-hover text-fg-muted",
  googleTask: "border-border-strong bg-hover text-fg"
}
const BLOCK = "absolute z-2 flex cursor-default flex-col gap-px overflow-hidden rounded-item border-0 px-2 py-0.75 text-left [font:inherit] transition-[filter] duration-(--dur-fast) hover:brightness-125 motion-reduce:transition-none"
/** A block is opaque, so the hour lines don't cross its text: its kind's tint painted over the surface. */
const FILL: Record<AgendaItem["kind"], string> = {
  meeting: "bg-surface bg-[linear-gradient(var(--color-accent-soft),var(--color-accent-soft))]",
  routine: "bg-surface bg-[linear-gradient(var(--color-bg-hover),var(--color-bg-hover))]",
  googleTask: "bg-surface bg-[linear-gradient(var(--color-bg-hover),var(--color-bg-hover))]"
}
const SUB = "truncate text-label leading-3.5 tabular-nums text-fg-muted"
/** A block's place across the column: 4px from each edge, 2px between neighbours. */
const across = ({ left, width }: { left: number; width: number }) => ({ left: `calc(4px + (100% - 6px) * ${left})`, width: `calc((100% - 6px) * ${width} - 2px)` })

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

/** An item with its start time: a day of the month, and the list behind "+N". */
export function TimedItem({ item, onPick, onMenu }: { item: AgendaItem; onPick: (item: AgendaItem) => void; onMenu: OpenMeetingMenu }) {
  return (
    <button type="button" className={cx("block w-full cursor-default truncate rounded-tag border px-1.5 py-px text-left font-[inherit] text-small hover:border-fg-muted", KIND[item.kind])} {...meetingItemEvents(item, onPick, onMenu)} title={`${item.title}: ${clock(item.start)}`}>
      {`${clock(item.start)} `}{item.title}
    </button>
  )
}

/** The narrow "+N" of a crowded week column: it lists the events it stands for. */
function More({ items, style, onPick, onMenu }: { items: readonly AgendaItem[]; style: CSSProperties; onPick: (item: AgendaItem) => void; onMenu: OpenMeetingMenu }) {
  const [open, setOpen] = useState(false)
  const label = m("hiddenEvents", { count: items.length })
  return (
    <Popover
      label={label}
      placement="bottom start"
      className="min-w-56"
      isOpen={open}
      onOpenChange={setOpen}
      trigger={
        <AriaButton className={cx(BLOCK, KIND.routine, FILL.routine, "items-center justify-center px-0 text-label font-semibold")} style={style} aria-label={label}>
          +{items.length}
        </AriaButton>
      }
    >
      {items.map((item) => (
        <TimedItem
          key={item.id}
          item={item}
          onPick={(picked) => {
            setOpen(false)
            onPick(picked)
          }}
          onMenu={(picked, at) => {
            setOpen(false)
            onMenu(picked, at)
          }}
        />
      ))}
    </Popover>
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
      <div className="relative flex h-11 flex-none phone:h-13 after:absolute after:inset-x-0 phone:after:inset-x-3.5 after:bottom-0 after:h-px after:bg-border">
        <div className="w-12 flex-none" />
        <div className={cx("flex min-w-0 flex-1", SLIDE)} key={`head-${slideKey}`} style={slideStyle}>
          {dayList.map((day, d) => {
            const { name, number } = weekdayShort(atMinutes(day, 12 * 60) ?? from)
            return (
              <div key={day} className="flex flex-1 items-center justify-center gap-1 text-small text-fg-muted phone:flex-col phone:gap-0 phone:text-label">
                <span>{name}</span>
                <span className={cx("inline-flex h-6 items-center justify-center text-body font-semibold tabular-nums", d === today ? TODAY : "text-fg")} aria-current={d === today ? "date" : undefined}>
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
                <span key={h} className="absolute right-2 text-label text-fg-muted tabular-nums" style={{ top }}>
                  {String(h).padStart(2, "0")}:00
                </span>
              )
            })}
            {todayShown && (
              <span className="absolute right-2 bg-surface not-phone:bg-canvas text-label font-semibold text-fg tabular-nums" style={{ top: topOf(nowMinutes, 38) - 8 }}>
                {clock(now)}
              </span>
            )}
          </div>
          <div className={cx("flex min-w-0 flex-1", SLIDE)} key={`cols-${slideKey}`} style={slideStyle}>
            {dayList.map((day, d) => (
              <DayColumn
                key={day}
                week={days > 1}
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
  week,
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
  /** Several days share the grid, so a column is narrow. */
  week: boolean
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
  const drawn = blocks.map(({ item, at }) => {
    const height = item.kind === "meeting" ? Math.max((at.span / 60) * HOUR_PX - 2, MEETING_MIN_PX) : ROUTINE_PX
    return { item, height, top: topOf(at.minutes, height) }
  })
  const { boxes, more } = agenda.sideBySide(drawn.map(({ top, height }) => [top, top + height] as const), week)
  const bands = quiet ? (quiet[0] < quiet[1] ? [[quiet[0], quiet[1]]] : [[quiet[0], 24 * 60], [0, quiet[1]]]).filter(([s, e]) => e! > s!) : []
  return (
    <div className="relative min-w-0 flex-1 border-l border-border" style={{ height: DAY_PX }}>
      {HOURS.map((h) => (
        <i key={h} className="absolute inset-x-0 -mt-px h-px bg-border" style={{ top: h * HOUR_PX }} />
      ))}
      {bands.map(([s, e]) => (
        <i key={s} className="absolute inset-x-0 bg-canvas/60 not-phone:bg-frame/60" style={{ top: (s! / 60) * HOUR_PX, height: ((e! - s!) / 60) * HOUR_PX }} />
      ))}
      {weekday < 5 && <i className="absolute inset-x-0 h-0 border-t border-dashed border-border-strong" style={{ top: topOf(dayStart, 38) }} />}
      <div className="absolute inset-0 cursor-default" aria-hidden onPointerMove={(e) => setGhost(halfAt(e.nativeEvent.offsetY))} onPointerLeave={() => setGhost(null)} onClick={(e) => onSlot(halfAt(e.nativeEvent.offsetY) * 30)} />
      {ghost !== null && (
        <SlotGhost style={{ transform: `translateY(${(ghost * HOUR_PX) / 2}px)` }}>
          <span>{clock30(ghost * 30)}</span>
        </SlotGhost>
      )}
      {drawn.map(({ item, height, top }, i) => {
        const box = boxes[i]
        if (!box) return null
        const meeting = item.kind === "meeting"
        const narrow = week && box.width < 1
        const times = `${clock(item.start)} – ${clock(item.end)}`
        const lead = meeting && height < TWO_LINES_PX && !narrow ? `${item.title} · ${clock(item.start)}` : item.title
        return (
          <button
            key={item.id}
            type="button"
            className={cx(BLOCK, KIND[item.kind], FILL[item.kind], !meeting && "justify-center", meeting && height >= TWO_LINES_PX && "pt-1.25", narrow && "px-1")}
            style={{ top, height, ...across(box) }}
            aria-label={`${item.title}: ${times}`}
            title={`${item.title}: ${times}`}
            data-testid={`agenda-block-${item.id}`}
            {...meetingItemEvents(item, onPick, onMenu)}
          >
            <span className={cx("flex min-w-0 items-center gap-1.5 text-label leading-3.75 font-semibold whitespace-nowrap", !meeting && "font-medium")}>
              {!meeting && face(item)}
              <span className={narrow && height >= WRAP_PX ? "line-clamp-2 whitespace-normal wrap-anywhere" : "truncate"}>{lead}</span>
            </span>
            {meeting && height >= TWO_LINES_PX && <span className={cx(SUB, narrow && "text-clip")}>{narrow ? clock(item.start) : times}</span>}
            {meeting && !narrow && height >= TWO_LINES_PX + 18 && item.link && <span className={SUB}>{agenda.linkName(item.link)}</span>}
          </button>
        )
      })}
      {more.map(({ top, bottom, hidden, ...box }) => (
        <More key={drawn[hidden[0]!]!.item.id} items={hidden.map((i) => drawn[i]!.item)} style={{ top, height: bottom - top, ...across(box) }} onPick={onPick} onMenu={onMenu} />
      ))}
      {nowAt !== null && <i className="pointer-events-none absolute inset-x-0 z-3 h-px bg-now before:absolute before:-top-0.75 before:-left-1 before:size-1.75 before:rounded-full before:bg-now" style={{ top: topOf(nowAt, 38) }} aria-hidden />}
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

/** A block in small: its own fill, with a hairline so the faint one still reads. */
const SWATCH = "h-2.5 rounded-[calc(var(--radius-tag)/2)] border border-border-strong"

/** What the colours mean, under the grid. */
export function Legend({ routines }: { routines: boolean }) {
  return (
    <>
      <Key swatch={cx(SWATCH, FILL.meeting)}>{t("agenda.legend.meeting")}</Key>
      {routines && <Key swatch={cx(SWATCH, FILL.routine)}>{t("agenda.legend.routine")}</Key>}
      <Key swatch="h-px bg-now">{t("agenda.legend.now")}</Key>
    </>
  )
}

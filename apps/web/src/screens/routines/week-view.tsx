// Routines › Week: seven days, each run at its time, filled by how it ended (needs you, something new, nothing new), the
// coming ones dashed; quiet hours shaded, a dashed line where the day usually starts, the now line across today. A run
// opens its routine's sheet; an empty half hour starts a new routine there. A coming run of a simple schedule can be
// dragged to another day or time: the routine's schedule moves with it.
import { AgentFace, Button, IconButton, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ChevronLeft, ChevronRight } from "@zorel/icons"
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { Link, useNavigate } from "react-router"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { runBroke } from "../../shell/rules"
import { agentLook, type Around, type Routine, type Week } from "./data"
import { dayMonth, hm, weekdayAbbr } from "../agenda/format"
import { DAY_MS, minutesOf, weekStart, weekdayIndex } from "../agenda/time"
import { tk } from "./i18n"
import { CARD, Dot, Problem } from "./parts"
import { SlotGhost } from "../slot-ghost"
import "../motion.css"
import { landing, lanes, moveCron, weekCounts } from "./week"

const HOUR_PX = 44
const DAY_PX = 24 * HOUR_PX
/** The seven day columns and the 23 hour marks between the 24 hours of a day. */
const DAYS = Array.from({ length: 7 }, (_, i) => i)
const HOUR_MARKS = Array.from({ length: 23 }, (_, i) => i)
const BLOCK_PX = 38
const HOURS_WIDTH = 52
const MIN_DAY_WIDTH = 96
const MIN_LANE_WIDTH = 64
const DRAG_PX = 4
/** The week sliding in from the side it moved to (`--slide`). */
const SLIDE = "flex min-w-0 flex-1 animate-[slide-in-solid_220ms_ease-out] motion-reduce:animate-none"

/** A block's wash by how the run ended (a coming one is dashed). It lies over the card's own fill, so the hour and now lines pass behind the words. */
const LOOK: Record<Look, string> = {
  needs: "[--wash:var(--color-wait-soft)] text-warning",
  something: "[--wash:var(--color-accent-soft)] text-accent-text",
  nothing: "[--wash:var(--color-bg-control)] text-fg-muted",
  planned: "border-border-strong border-dashed text-fg-muted"
}

/** The half hour (0 to 47) a pointer height inside a day column falls in. */
const halfAt = (offsetY: number) => Math.min(47, Math.max(0, Math.floor((offsetY / HOUR_PX) * 2)))

type Look = "needs" | "something" | "nothing" | "planned"
// A quiet run looks like a run that found nothing: the week shows what happened, not what was said.
const LOOK_OF: Record<"nothing" | "quiet" | "something" | "needs", Look> ={ nothing: "nothing", quiet: "nothing", something: "something", needs: "needs" }
interface Block {
  key: string
  day: number
  minutes: number
  title: string
  meta: string
  look: Look
  agent: string
  routine: string
  run: string | undefined
  lane: number
  laneCount: number
  movable: boolean
  /** The run broke: its line is red, not the amber of a run that waits for the person. */
  broke?: boolean
}

interface Drag {
  routine: string
  key: string
  day: number
  minutes: number
  from: [number, number]
  at: [number, number]
  moved: boolean
}

/** Where a drag lands: the day (0 = Monday) and the minutes after midnight. `colW`: one day column's width. */
export function dropTarget(d: Drag, colW: number): [number, number] {
  return landing(d.day, Math.max(0, d.minutes), (d.at[0] - d.from[0]) / Math.max(1, colW), ((d.at[1] - d.from[1]) / HOUR_PX) * 60)
}

export function dropTargetAt(d: Drag, columns: readonly { left: number; width: number }[]): [number, number] {
  const found = columns.findIndex((column) => d.at[0] < column.left + column.width)
  const day = found < 0 ? columns.length - 1 : found
  return landing(d.day, Math.max(0, d.minutes), day - d.day, ((d.at[1] - d.from[1]) / HOUR_PX) * 60)
}

/** The week's blocks: the runs that ended, and the coming ones. */
export function blocksOf(week: Week, routines: readonly Routine[], from: number): Block[] {
  const routine = (id: string) => routines.find((r) => r.id === id)
  const day = (at: number) => Math.floor((at - from) / DAY_MS)
  const runs = week.runs.flatMap((run): Block[] => {
    const r = routine(run.routineId)
    if (!r || !run.outcome) return []
    const broke = runBroke(run.summary)
    return [{ key: run.id, run: run.id, day: day(run.createdAt), minutes: minutesOf(run.createdAt), title: r.name, meta: broke ? tk(`routines.runs.${broke.how}`) : run.summary || tk(`routines.runs.outcome.${run.outcome}`), look: broke ? "nothing" : LOOK_OF[run.outcome], broke: !!broke, agent: r.agentId, routine: r.id, lane: 0, laneCount: 1, movable: false }]
  })
  const planned = week.planned.flatMap((p, i): Block[] => {
    const r = routine(p.routineId)
    if (!r) return []
    return [{ key: `p${i}`, run: undefined, day: day(p.at), minutes: minutesOf(p.at), title: r.name, meta: t("routines.legend.planned"), look: "planned", agent: r.agentId, routine: r.id, lane: 0, laneCount: 1, movable: r.cron !== null && moveCron(r.cron, 0, 0) !== null }]
  })
  const all = [...runs, ...planned]
  for (const d of DAYS) {
    const mine = all.filter((b) => b.day === d)
    lanes(mine.map((b) => [topOf(b.minutes), topOf(b.minutes) + BLOCK_PX] as const)).forEach((placement, i) => { Object.assign(mine[i]!, placement) })
  }
  return all
}

const topOf = (minutes: number) => (minutes / 60) * HOUR_PX

export function blockPosition(block: Pick<Block, "minutes" | "lane" | "laneCount">) {
  const width = 100 / block.laneCount
  const start = block.lane * width
  const end = (block.laneCount - block.lane - 1) * width
  return {
    top: topOf(block.minutes),
    height: BLOCK_PX,
    left: `calc(${start}% + var(--spacing) * ${block.lane === 0 ? 1 : 0.5})`,
    right: `calc(${end}% + var(--spacing) * ${block.lane === block.laneCount - 1 ? 1 : 0.5})`
  }
}

export function WeekView({ around, onSheet, patch, error }: { around: Around; onSheet: (routine: string, run?: string) => void; patch: (id: string, cron: string) => void; error: string | null }) {
  const go = useNavigate()
  const [offset, setOffset] = useState(0)
  const now = Date.now()
  const from = weekStart(now, offset)
  const { state, reload } = useResource(() => engine.routines.week(from, from + 7 * DAY_MS), ["routines"], `routines.week:${from}`)
  const week = state.kind === "ready" ? state.data : undefined
  const failed = state.kind === "failed"
  const blocks = useMemo(() => (week ? blocksOf(week, around.routines, from) : []), [week, around.routines, from])
  const dayWidths = DAYS.map((day) => Math.max(MIN_DAY_WIDTH, ...blocks.filter((block) => block.day === day).map((block) => block.laneCount * MIN_LANE_WIDTH)))
  const gridMinWidth = HOURS_WIDTH + dayWidths.reduce((sum, width) => sum + width, 0)
  const counts = week ? weekCounts(week.runs) : { done: 0, told: 0, needs: 0 }
  const today = Math.floor((now - from) / DAY_MS)
  const nowMinutes = minutesOf(now)
  const scroller = useRef<HTMLDivElement>(null)
  const cols = useRef<(HTMLDivElement | null)[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  // The empty half hour under the pointer: a dashed placeholder with its time; pressing it starts a routine there.
  const [ghost, setGhost] = useState<{ day: number; half: number } | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const draggedKey = useRef<string | null>(null)
  const [slide, setSlide] = useState(0)
  const measuredColumns = () => cols.current.map((node) => node?.getBoundingClientRect()).filter((rect): rect is DOMRect => !!rect)

  // Open on the working hours once: an hour before the day starts (again when a failed week comes back and the grid is drawn anew).
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, around.dayStart / 60 - 1) * HOUR_PX
  }, [around.dayStart, failed])

  const move = (next: number) => { setSlide(Math.sign(next - offset)); setOffset(next) }
  const set = (d: Drag | null) => { dragRef.current = d; setDrag(d) }

  const onDown = (e: ReactPointerEvent, b: Block) => {
    draggedKey.current = null
    if (!b.movable || e.button !== 0 || dragRef.current) return
    const pointerId = e.pointerId
    const at: [number, number] = [e.clientX, e.clientY]
    set({ routine: b.routine, key: b.key, day: b.day, minutes: b.minutes, from: at, at, moved: false })
    const onMove = (m: PointerEvent) => {
      const d = dragRef.current
      if (!d || m.pointerId !== pointerId) return
      const at: [number, number] = [m.clientX, m.clientY]
      set({ ...d, at, moved: d.moved || Math.abs(at[0] - d.from[0]) >= DRAG_PX || Math.abs(at[1] - d.from[1]) >= DRAG_PX })
    }
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      const d = dragRef.current
      set(null)
      if (!d?.moved || up.type === "pointercancel") return
      draggedKey.current = d.key
      const columns = measuredColumns()
      const [day, minutes] = columns.length === DAYS.length
        ? dropTargetAt({ ...d, at: [up.clientX, up.clientY] }, columns)
        : dropTarget({ ...d, at: [up.clientX, up.clientY] }, columns[0]?.width ?? 0)
      const r = around.routines.find((x) => x.id === d.routine)
      const cron = r?.cron ? moveCron(r.cron, (day + 1) % 7, minutes) : null
      if (cron && cron !== r?.cron) patch(d.routine, cron)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
  }

  const quiet = around.quiet
  const shades = quiet ? (quiet.from < quiet.to ? [[quiet.from, quiet.to]] : [[0, quiet.to], [quiet.from, 24 * 60]]) : []

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton icon={ChevronLeft} label={t("routines.prevWeek")} onPress={() => move(offset - 1)} />
        <IconButton icon={ChevronRight} label={t("routines.nextWeek")} onPress={() => move(offset + 1)} />
        <Button variant="secondary" size="sm" onPress={() => move(0)}>{t("routines.thisWeek")}</Button>
        <strong className="ms-2 text-lead font-semibold">{dayMonth(from)} – {dayMonth(from + 6 * DAY_MS)}</strong>
        {counts.done > 0 && <span className="text-fg-muted phone:hidden">{t("routines.stats.runs")} {counts.done} · {t("routines.stats.told")} {counts.told}</span>}
        {counts.needs > 0 && <Button variant="ghost" size="sm" onPress={() => go("/inbox")}>{t("routines.sideNeeds", { count: counts.needs })}</Button>}
        <span className="ms-auto text-small text-fg-muted phone:hidden">
          {[t("routines.dayStartsAround", { time: hm(around.dayStart) }), quiet ? t("routines.quietFromTo", { from: hm(quiet.from), to: hm(quiet.to) }) : undefined].filter(Boolean).join(" · ")}{" "}
          <Link to="/settings" className="text-fg-muted underline underline-offset-2 hover:text-fg">{t("routines.change")}</Link>
        </span>
      </div>
      {state.kind === "failed" ? <Failed text={t("routines.loadFailed")} detail={state.message} onRetry={reload} /> : <>
      <div className={cx(CARD, "min-h-0 flex-1 overflow-auto")} ref={scroller}>
        <div className="sticky top-0 z-3 flex min-h-11 border-b border-border bg-surface" style={{ minWidth: gridMinWidth }}>
          <div className="sticky left-0 z-1 flex-none bg-surface" style={{ width: HOURS_WIDTH }} />
          <div key={`head-${offset}`} className={SLIDE} style={{ ["--slide" as string]: `${slide * 32}px` }}>
            {DAYS.map((d) => {
              const at = from + d * DAY_MS
              return (
                <div key={d} style={{ minWidth: dayWidths[d] }} className="flex min-w-0 flex-1 items-center justify-center gap-2 border-s border-border text-fg-muted" aria-current={d === today ? "date" : undefined}>
                  {weekdayAbbr((weekdayIndex(at) + 1) % 7)} <span className={cx("inline-flex size-5.5 items-center justify-center rounded-full font-semibold text-fg", d === today && "bg-fg text-canvas")}>{new Date(at).getDate()}</span>
                </div>
              )
            })}
          </div>
        </div>
        {/* The space below midnight keeps a last-minute card visible without shifting its start. */}
        <div className="flex" style={{ height: DAY_PX + BLOCK_PX, minWidth: gridMinWidth }}>
          <div className="sticky left-0 z-2 flex-none bg-surface" style={{ width: HOURS_WIDTH }} aria-hidden>
            {HOUR_MARKS.map((i) => <span key={i} className="absolute right-2 -translate-y-1/2 text-label leading-label text-fg-dim tabular-nums" style={{ top: HOUR_PX * (i + 1) }}>{hm((i + 1) * 60)}</span>)}
          </div>
          <div key={`cols-${offset}`} className={SLIDE} style={{ ["--slide" as string]: `${slide * 32}px` }}>
            {DAYS.map((d) => {
              const weekday = (d + 1) % 7
              const mine = blocks.filter((b) => b.day === d)
              return (
                <div key={d} ref={(node) => { cols.current[d] = node }} className="relative min-w-0 flex-1 border-s border-b border-border" style={{ height: DAY_PX, minWidth: dayWidths[d] }}>
                  {HOUR_MARKS.map((i) => <i key={i} className="absolute inset-x-0 h-0 border-t border-border" style={{ top: HOUR_PX * (i + 1) }} />)}
                  {shades.map(([a, b]) => <i key={`${a}-${b}`} className="absolute inset-x-0 bg-control opacity-50" style={{ top: HOUR_PX * (a! / 60), height: HOUR_PX * ((b! - a!) / 60) }} />)}
                  <i className="absolute inset-x-0 h-0 border-t border-dashed border-fg-dim" style={{ top: HOUR_PX * (around.dayStart / 60) }} />
                  {/* An empty half hour, pressed, starts a new routine there: a pointer shortcut; the header's New routine is the keyboard's way. */}
                  <div
                    className="absolute inset-0 cursor-default"
                    aria-hidden
                    onPointerMove={(e) => {
                      if (drag) return
                      const half = halfAt(e.nativeEvent.offsetY)
                      setGhost((g) => (g?.day === d && g.half === half ? g : { day: d, half }))
                    }}
                    onPointerLeave={() => setGhost(null)}
                    onClick={(e) => go(`/routines/new?day=${weekday}&minutes=${halfAt(e.nativeEvent.offsetY) * 30}`)}
                  />
                  {ghost?.day === d && !drag && (
                    <SlotGhost style={{ transform: `translateY(${(ghost.half * HOUR_PX) / 2}px)` }}>
                      <span>{hm(ghost.half * 30)}</span>
                    </SlotGhost>
                  )}
                  {mine.map((b) => {
                    const moving = drag?.moved && drag.key === b.key ? drag : null
                    const [dx, dy] = moving ? [moving.at[0] - moving.from[0], moving.at[1] - moving.from[1]] : [0, 0]
                    let meta = b.meta
                    if (moving) {
                      const columns = measuredColumns()
                      const [td, tm] = columns.length === DAYS.length ? dropTargetAt(moving, columns) : dropTarget(moving, columns[0]?.width ?? 0)
                      meta = `${weekdayAbbr((td + 1) % 7)} ${hm(tm)}`
                    }
                    return (
                      <button
                        key={b.key}
                        type="button"
                        className={cx("absolute z-1 flex touch-none flex-col justify-center overflow-hidden rounded-item border border-transparent bg-surface bg-[image:linear-gradient(var(--wash,transparent),var(--wash,transparent))] px-1.5 text-start text-small font-[inherit] leading-label hover:border-fg-muted", LOOK[b.look], b.movable && "cursor-grab", moving && "z-2")}
                        aria-label={`${b.title}: ${meta}${moving ? "" : ` · ${hm(b.minutes)}`}`}
                        title={`${b.title}: ${meta}${moving ? "" : ` · ${hm(b.minutes)}`}`}
                        style={{ ...blockPosition(b), transform: moving ? `translate(${dx}px, ${dy}px)` : undefined }}
                        onPointerDown={(e) => onDown(e, b)}
                        onClick={(e) => {
                          if (e.detail > 0 && draggedKey.current === b.key) return
                          onSheet(b.routine, b.run)
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 font-medium"><AgentFace {...agentLook(around.agents, b.agent)} size={14} /><span className="min-w-0 truncate">{b.title}</span></span>
                        <span className={cx("min-w-0 truncate", b.broke ? "text-danger" : "opacity-80")}>{meta}</span>
                      </button>
                    )
                  })}
                  {d === today && <i className="pointer-events-none absolute inset-x-0 h-0 border-t-2 border-fg-muted before:absolute before:-top-1.25 before:-left-1 before:size-2 before:rounded-full before:bg-fg-muted" style={{ top: HOUR_PX * (nowMinutes / 60) }} />}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-small text-fg-muted">
        <Key><Dot outcome="needs" /> {t("routines.legend.needs")}</Key>
        <Key><Dot outcome="something" /> {t("routines.legend.something")}</Key>
        <Key><Dot outcome="nothing" /> {t("routines.legend.nothing")}</Key>
        <Key><i className="inline-block h-2 w-3 rounded-[calc(var(--radius-tag)/3)] border border-dashed border-fg-dim" /> {t("routines.legend.planned")}</Key>
        <Key><i className="inline-block w-3 border-t border-dashed border-fg-dim" /> {t("routines.legend.dayStart")}</Key>
      </div>
      </>}
      {error && <Problem role="alert">{error}</Problem>}
    </div>
  )
}

function Key({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}</span>
}

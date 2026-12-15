// Routines › Week: seven days, each run at its time, filled by how it ended (needs you, something new, nothing new), the
// coming ones dashed; quiet hours shaded, a dashed line where the day usually starts, the now line across today. A run
// opens its routine's sheet; an empty half hour starts a new routine there. A coming run of a simple schedule can be
// dragged to another day or time: the routine's schedule moves with it.
import { AgentFace, Button, IconButton, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ChevronLeft, ChevronRight } from "@zorel/icons"
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { agentLook, type Around, type Routine, type Week } from "./data"
import { DAY_MS, dayMonth, hm, minutesOf, weekStart, weekdayAbbr, weekdayIndex } from "./dates"
import { tk } from "./i18n"
import { CARD, Dot, Problem } from "./parts"
import { SlotGhost } from "../slot-ghost"
import "../motion.css"
import { landing, lanes, moveCron, weekCounts } from "./week"

const HOUR_PX = 44
/** The seven day columns and the 23 hour marks between the 24 hours of a day. */
const DAYS = Array.from({ length: 7 }, (_, i) => i)
const HOUR_MARKS = Array.from({ length: 23 }, (_, i) => i)
const BLOCK_PX = 38
const DRAG_PX = 4
/** The week sliding in from the side it moved to (`--slide`). */
const SLIDE = "flex min-w-0 flex-1 animate-[slide-in-solid_220ms_ease-out] motion-reduce:animate-none"

/** A block's fill by how the run ended (a coming one is dashed): colour, then border. */
const LOOK: Record<Look, string> = {
  needs: "bg-wait-soft text-warning",
  something: "bg-accent-faint text-accent-text",
  nothing: "bg-control text-fg-muted",
  planned: "border-border-strong border-dashed bg-transparent text-fg-muted"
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
  movable: boolean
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

/** The week's blocks: the runs that ended, and the coming ones. */
export function blocksOf(week: Week, routines: readonly Routine[], from: number): Block[] {
  const routine = (id: string) => routines.find((r) => r.id === id)
  const day = (at: number) => Math.floor((at - from) / DAY_MS)
  const runs = week.runs.flatMap((run): Block[] => {
    const r = routine(run.routineId)
    if (!r || !run.outcome) return []
    return [{ key: run.id, run: run.id, day: day(run.createdAt), minutes: minutesOf(run.createdAt), title: r.name, meta: run.summary || tk(`routines.runs.outcome.${run.outcome}`), look: LOOK_OF[run.outcome], agent: r.agentId, routine: r.id, lane: 0, movable: false }]
  })
  const planned = week.planned.flatMap((p, i): Block[] => {
    const r = routine(p.routineId)
    if (!r) return []
    return [{ key: `p${i}`, run: undefined, day: day(p.at), minutes: minutesOf(p.at), title: r.name, meta: t("routines.legend.planned"), look: "planned", agent: r.agentId, routine: r.id, lane: 0, movable: r.cron !== null && moveCron(r.cron, 0, 0) !== null }]
  })
  const all = [...runs, ...planned]
  // Blocks close in time cascade, per day.
  for (let d = 0; d < 7; d++) {
    const mine = all.filter((b) => b.day === d).sort((a, b) => a.minutes - b.minutes)
    const tall = (BLOCK_PX / HOUR_PX) * 60
    lanes(mine.map((b) => [b.minutes, b.minutes + tall] as const)).forEach((l, i) => { mine[i]!.lane = l })
  }
  return all
}

const topOf = (minutes: number) => Math.min(Math.max(0, (minutes / 60) * HOUR_PX), 24 * HOUR_PX - BLOCK_PX)

export function WeekView({ around, onSheet, patch, error }: { around: Around; onSheet: (routine: string, run?: string) => void; patch: (id: string, cron: string) => void; error: string | null }) {
  const go = useNavigate()
  const [offset, setOffset] = useState(0)
  const now = Date.now()
  const from = weekStart(now, offset)
  const { state, reload } = useResource(() => engine.routines.week(from, from + 7 * DAY_MS), ["routines"])
  const first = useRef(true)
  // The loader reads the week shown now: read again when another week is picked.
  useEffect(() => { if (first.current) first.current = false; else reload() }, [from, reload])
  const week = state.kind === "ready" ? state.data : undefined
  const blocks = useMemo(() => (week ? blocksOf(week, around.routines, from) : []), [week, around.routines, from])
  const counts = week ? weekCounts(week.runs) : { done: 0, told: 0, needs: 0 }
  const today = Math.floor((now - from) / DAY_MS)
  const nowMinutes = minutesOf(now)
  const scroller = useRef<HTMLDivElement>(null)
  const col = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // The empty half hour under the pointer: a dashed placeholder with its time; pressing it starts a routine there.
  const [ghost, setGhost] = useState<{ day: number; half: number } | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [slide, setSlide] = useState(0)

  // Open on the working hours once: an hour before the day starts.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, around.dayStart / 60 - 1) * HOUR_PX
  }, [around.dayStart])

  const move = (next: number) => { setSlide(Math.sign(next - offset)); setOffset(next) }
  const set = (d: Drag | null) => { dragRef.current = d; setDrag(d) }

  const onDown = (e: ReactPointerEvent, b: Block) => {
    if (!b.movable) return
    const at: [number, number] = [e.clientX, e.clientY]
    set({ routine: b.routine, key: b.key, day: b.day, minutes: b.minutes, from: at, at, moved: false })
    const onMove = (m: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const at: [number, number] = [m.clientX, m.clientY]
      set({ ...d, at, moved: d.moved || Math.abs(at[0] - d.from[0]) >= DRAG_PX || Math.abs(at[1] - d.from[1]) >= DRAG_PX })
    }
    const onUp = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      const d = dragRef.current
      set(null)
      if (!d?.moved) return
      const [day, minutes] = dropTarget(d, col.current?.getBoundingClientRect().width ?? 0)
      const r = around.routines.find((x) => x.id === d.routine)
      const cron = r?.cron ? moveCron(r.cron, (day + 1) % 7, minutes) : null
      if (cron && cron !== r?.cron) patch(d.routine, cron)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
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
        {counts.done > 0 && <span className="text-fg-muted">{t("routines.stats.runs")} {counts.done} · {t("routines.stats.told")} {counts.told}</span>}
        {counts.needs > 0 && <Button variant="ghost" size="sm" onPress={() => go("/inbox")}>{t("routines.sideNeeds", { count: counts.needs })}</Button>}
        <span className="ms-auto text-body-xs text-fg-muted">
          {[t("routines.dayStartsAround", { time: hm(around.dayStart) }), quiet ? t("routines.quietFromTo", { from: hm(quiet.from), to: hm(quiet.to) }) : undefined].filter(Boolean).join(" · ")}{" "}
          <Link to="/settings" className="no-underline">{t("routines.change")}</Link>
        </span>
      </div>
      <div className={cx(CARD, "flex min-h-0 flex-1 flex-col overflow-hidden")}>
        {/* The head scrolls (hidden content) so it reserves the body's scrollbar width and the day columns line up. */}
        <div className="flex min-h-11 flex-none overflow-y-scroll border-b border-border">
          <div className="w-13 flex-none" />
          <div key={`head-${offset}`} className={SLIDE} style={{ ["--slide" as string]: `${slide * 32}px` }}>
            {DAYS.map((d) => {
              const at = from + d * DAY_MS
              return (
                <div key={d} className="flex flex-1 items-center justify-center gap-2 border-s border-border text-fg-muted" aria-current={d === today ? "date" : undefined}>
                  {weekdayAbbr((weekdayIndex(at) + 1) % 7)} <span className={cx("inline-flex size-5.5 items-center justify-center rounded-full font-semibold text-fg", d === today && "bg-accent text-on-accent")}>{new Date(at).getDate()}</span>
                </div>
              )
            })}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-scroll" ref={scroller}>
          <div className="flex" style={{ height: 24 * HOUR_PX }}>
            <div className="relative w-13 flex-none" aria-hidden>
              {HOUR_MARKS.map((i) => <span key={i} className="absolute right-2 text-label text-fg-dim" style={{ top: HOUR_PX * (i + 1) - 7 }}>{hm((i + 1) * 60)}</span>)}
            </div>
            <div key={`cols-${offset}`} className={SLIDE} style={{ ["--slide" as string]: `${slide * 32}px` }}>
              {DAYS.map((d) => {
                const weekday = (d + 1) % 7
                const mine = blocks.filter((b) => b.day === d)
                return (
                  <div key={d} ref={d === 0 ? col : undefined} className="relative min-w-0 flex-1 border-s border-border">
                    {HOUR_MARKS.map((i) => <i key={i} className="absolute inset-x-0 h-0 border-t border-border" style={{ top: HOUR_PX * (i + 1) }} />)}
                    {shades.map(([a, b]) => <i key={`${a}-${b}`} className="absolute inset-x-0 bg-control opacity-50" style={{ top: HOUR_PX * (a! / 60), height: HOUR_PX * ((b! - a!) / 60) }} />)}
                    <i className="absolute inset-x-0 h-0 border-t border-dashed border-fg-dim" style={{ top: HOUR_PX * (around.dayStart / 60) }} />
                    {/* An empty half hour, pressed, starts a new routine there: a pointer shortcut; the header's New routine is the keyboard's way. */}
                    <div
                      className="absolute inset-0 cursor-pointer"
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
                      if (moving) { const [td, tm] = dropTarget(moving, col.current?.getBoundingClientRect().width ?? 0); meta = `${weekdayAbbr((td + 1) % 7)} ${hm(tm)}` }
                      return (
                        <button
                          key={b.key}
                          type="button"
                          className={cx("absolute right-1 z-1 flex h-9.5 touch-none flex-col justify-center overflow-hidden rounded-item border border-transparent px-1.5 text-start text-small font-[inherit] leading-[inherit] hover:border-fg-muted", LOOK[b.look], b.movable && "cursor-grab")}
                          aria-label={`${b.title}: ${meta}`}
                          title={`${b.title}: ${meta}`}
                          style={{ top: topOf(b.minutes) + dy, left: 4 + b.lane * 14 + dx }}
                          onPointerDown={(e) => onDown(e, b)}
                          onClick={() => {
                            if (drag?.moved) return
                            onSheet(b.routine, b.run)
                          }}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 font-medium"><AgentFace {...agentLook(around.agents, b.agent)} size={14} /><span className="min-w-0 truncate">{b.title}</span></span>
                          <span className="min-w-0 truncate opacity-80">{meta}</span>
                        </button>
                      )
                    })}
                    {d === today && <i className="absolute inset-x-0 z-2 h-0 border-t-2 border-danger before:absolute before:-top-1.25 before:-left-1 before:size-2 before:rounded-full before:bg-danger" style={{ top: HOUR_PX * (nowMinutes / 60) }} />}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-fg-muted">
        <Key><Dot outcome="needs" /> {t("routines.legend.needs")}</Key>
        <Key><Dot outcome="something" /> {t("routines.legend.something")}</Key>
        <Key><Dot outcome="nothing" /> {t("routines.legend.nothing")}</Key>
        <Key><i className="inline-block h-2 w-3 rounded-[calc(var(--radius-tag)/3)] border border-dashed border-fg-dim" /> {t("routines.legend.planned")}</Key>
        <Key><i className="inline-block w-3 border-t border-dashed border-fg-dim" /> {t("routines.legend.dayStart")}</Key>
      </div>
      {state.kind === "failed" && <Problem role="alert">{state.message}</Problem>}
      {error && <Problem role="alert">{error}</Problem>}
    </div>
  )
}

function Key({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}</span>
}

// Several lines over the same columns (Usage's days by model or agent, a subscription's windows): hairline gridlines with
// their values on the left, the columns' labels below, a line and a soft area per series (smooth and monotone, so it never
// swings past its points), the last point marked. The chart is a slider: a Tab stop whose arrows, Home and End move a
// readout (a guide, a dot on every line and a tooltip), which the pointer moves too. The readout glides between columns and
// fades by transform and opacity only, and not at all under reduced motion. Ported from the GPUI client's ui/chart.rs.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { cx } from "../cx"
import { columnX, keyColumn, linePath, monotonePath, nearestColumn, ticks, valueBetween, type Point } from "./chart-rules"

export interface ChartSeries {
  name: string
  /** A CSS colour: a token, `var(--color-series-1)`. */
  color: string
  /** One value per column. */
  values: number[]
  /** What the tooltip says per column when the line is drawn on a scale of its own; empty: `show` writes the value. */
  tips?: string[]
}

export interface ChartProps {
  /** The chart's accessible name. */
  label: string
  /** One label per column. */
  labels: string[]
  series: ChartSeries[]
  /** What the plot's height stands for (`niceTop` of the peak). */
  top: number
  /** Writes a value (gridlines, tooltip); returning "" for the top draws no value axis. */
  show: (value: number) => string
  /** The column the axis always names and draws stronger (today). */
  mark?: number
  /** What the tooltip calls the columns' sum; none: no sum. */
  total?: string
  /** What is ahead: the values after column `from` are a forecast, between `low` and `high` (one per column from `from` on). The line is
   *  silver behind, coral up to now and violet, dashed, ahead. For a single series. */
  forecast?: { from: number; low: number[]; high: number[] } | undefined
  /** Straight segments instead of curves (a limit's history, where a reset is a drop). */
  straight?: boolean
  className?: string
}

/** The tooltip's width: fixed, so it can glide beside the guide and swap sides without jumping. */
const FADE = "transition-[transform,opacity] duration-220 ease-out motion-reduce:transition-none"
const DOT = cx("zr-chart-dot pointer-events-none absolute -top-1 -left-1 size-2 rounded-full border-2 border-surface", FADE)
const TIP_W = 168
const TIP_GAP = 12
/** px per character of the axis labels' type, plus a margin: the axis never measures text, it estimates. */
const CHAR_W = 7.2
// ponytail: label widths are estimated from character counts, not measured with the font; measure (canvas) if a face with
// very different widths ships.
const labelWidth = (labels: string[]) => Math.ceil(Math.max(0, ...labels.map((l) => l.length)) * CHAR_W) + 4

/** The readout at column `i`: its label, then each line's value there (its tip where it has one). */
export function readout(labels: string[], series: ChartSeries[], show: (v: number) => string, i: number): string {
  return `${labels[i] ?? ""}: ${series.map((s) => `${s.name} ${tipAt(s, i, show)}`).join(", ")}`
}

/** What a line says at column `i`: its tip there, else `show` of its value. */
export function tipAt(s: ChartSeries, i: number, show: (v: number) => string): string {
  return s.tips?.[i] ?? show(s.values[i] ?? 0)
}

/** One line in time: what was, up to the "now" line, and where it leads. */
function Timeline({ points, low, high, from, h }: { points: Point[]; low: Point[]; high: Point[]; from: number; h: number }) {
  const past = points.slice(0, from + 1)
  const now = past[past.length - 1]
  if (!now) return null
  const trace = monotonePath(past)
  const band = (k: number) => {
    const mid = points.slice(from)
    const at = (edge: Point[]) => mid.map((p, i) => ({ x: p.x, y: p.y + ((edge[i]?.y ?? p.y) - p.y) * k }))
    return `${linePath(at(high))} ${linePath(at(low).reverse()).replace("M", "L")}Z`
  }
  return (
    <g>
      <defs>
        <linearGradient id="zr-time-line" gradientUnits="userSpaceOnUse" x1={past[0]!.x} x2={Math.max(now.x, past[0]!.x + 1)} y1={0} y2={0}>
          <stop offset="0" stopColor="var(--color-past)" stopOpacity={0.45} /><stop offset="0.7" stopColor="var(--color-past)" /><stop offset="1" stopColor="var(--color-now)" />
        </linearGradient>
        <linearGradient id="zr-time-fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="white" stopOpacity={0.5} /><stop offset="1" stopColor="white" stopOpacity={0.12} /></linearGradient>
        <mask id="zr-time-mask"><path d={`${trace} L${now.x} ${h} L${past[0]!.x} ${h}Z`} fill="url(#zr-time-fade)" /></mask>
        <pattern id="zr-time-hatch" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1={0} x2={0} y1={0} y2={6} stroke="var(--color-past)" strokeWidth={1.5} strokeOpacity={0.55} /></pattern>
      </defs>
      <rect x={past[0]!.x} y={0} width={Math.max(now.x - past[0]!.x, 0)} height={h} fill="url(#zr-time-hatch)" mask="url(#zr-time-mask)" />
      <path d={band(1)} fill="var(--color-next)" fillOpacity={0.1} />
      <path d={band(0.5)} fill="var(--color-next)" fillOpacity={0.16} />
      <path d={trace} fill="none" stroke="url(#zr-time-line)" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
      <path d={linePath(points.slice(from))} fill="none" stroke="var(--color-next)" strokeWidth={2} strokeDasharray="2 6" strokeLinecap="round" />
      <line x1={now.x} x2={now.x} y1={0} y2={h} stroke="var(--color-now)" strokeOpacity={0.55} />
      <path d={`M${now.x - 5} -9 h10 l-5 7Z`} fill="var(--color-now)" />
    </g>
  )
}

export function Chart({ label, labels, series, top, show, mark, total, forecast, straight = false, className }: ChartProps) {
  const columns = labels.length
  const last = Math.max(columns - 1, 0)
  const safeTop = top > 0 ? top : 1
  const wash = useId()
  const plotRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hovered, setHovered] = useState<number | null>(null)
  const [keyed, setKeyed] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  // The column the readout showed last: the tooltip fades out where it was.
  const [shown, setShown] = useState<number | null>(null)

  useLayoutEffect(() => {
    const node = plotRef.current
    if (!node) return
    const measure = (w: number, h: number) => setSize((old) => (old.w === w && old.h === h ? old : { w, h }))
    const rect = node.getBoundingClientRect()
    measure(rect.width, rect.height)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) measure(box.width, box.height)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const at = hovered ?? (focused ? (keyed ?? last) : null)
  const live = at !== null && at < columns ? at : null
  const cur = live ?? last
  useEffect(() => {
    if (live !== null) setShown(live)
  }, [live])
  const readoutColumn = live ?? shown
  const text = readout(labels, series, show, cur)
  const { w, h } = size
  const x = (i: number) => columnX(i, columns) * w
  const y = (v: number) => (1 - Math.min(Math.max(v / safeTop, 0), 1)) * h
  const presence = live !== null ? 1 : 0
  const guideX = readoutColumn === null ? x(last) : x(readoutColumn)
  const axisWidth = show(safeTop) === "" ? 0 : 60

  const onKeyDown = (event: React.KeyboardEvent) => {
    const next = keyColumn(event.key, cur, last)
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    setHovered(null)
    setKeyed(next)
  }
  const onPointerMove = (event: React.PointerEvent) => {
    const box = plotRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    const next = nearestColumn(columns, (event.clientX - box.left) / box.width)
    setHovered((old) => (old === next ? old : next))
  }

  const label_w = labelWidth(labels)
  const keep = [0, ...(mark !== undefined && mark < columns ? [mark] : []), last]
  const shownTicks = w > 0 ? ticks(Array.from({ length: columns }, (_, i) => x(i)), w, label_w, keep) : [...new Set(keep)]
  const points = (values: number[]): Point[] => values.map((v, i) => ({ x: x(i), y: y(v) }))

  const tip = readoutColumn === null ? undefined : readoutColumn
  const flip = guideX / (w || 1) > 0.6
  const tipLeft = Math.min(Math.max(guideX + TIP_GAP - (flip ? TIP_W + 2 * TIP_GAP : 0), 0), Math.max(w - TIP_W, 0))
  const sum = tip === undefined ? 0 : series.reduce((acc, s) => acc + (s.values[tip] ?? 0), 0)

  return (
    <div className={cx("zr-chart flex h-full min-h-0 flex-col gap-2.5 text-small leading-small", className)}>
      <div className="zr-chart-main flex min-h-0 flex-1">
        {axisWidth > 0 && (
          <div className="zr-chart-yaxis flex flex-none flex-col justify-between pr-2 text-right tabular-nums text-fg-dim" style={{ width: axisWidth }} aria-hidden>
            {[1, 0.5, 0].map((t) => <span key={t} className="first:-translate-y-1/2 last:translate-y-1/2">{show(safeTop * t)}</span>)}
          </div>
        )}
        <div
          ref={plotRef}
          className="zr-chart-plot relative h-full min-w-0 flex-1 touch-none rounded-tag outline-none"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={cur}
          aria-valuetext={text}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHovered(null)}
        >
          {w > 0 && h > 0 && (
            <svg className="zr-chart-svg absolute inset-0 overflow-visible" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
              {[0, 0.5, 1].map((t) => <line key={t} className="zr-chart-grid stroke-border stroke-1" x1={0} x2={w} y1={t * h} y2={t * h} />)}
              {forecast && <Timeline points={points(series[0]?.values ?? [])} low={points([...new Array<number>(forecast.from).fill(0), ...forecast.low]).slice(forecast.from)} high={points([...new Array<number>(forecast.from).fill(0), ...forecast.high]).slice(forecast.from)} from={forecast.from} h={h} />}
              {!forecast && series.map((s, n) => {
                const pts = points(s.values)
                if (pts.length === 0) return null
                const trace = straight ? linePath(pts) : monotonePath(pts)
                const first = pts[0]!
                const lastPoint = pts[pts.length - 1]!
                return (
                  <g key={s.name}>
                    <linearGradient id={`${wash}${n}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity={0.22} /><stop offset="1" stopColor={s.color} stopOpacity={0} /></linearGradient>
                    <path d={`${trace} L${lastPoint.x} ${h} L${first.x} ${h}Z`} fill={`url(#${wash}${n})`} stroke="none" />
                    <path d={trace} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  </g>
                )
              })}
            </svg>
          )}
          {w > 0 && columns > 0 && (
            <>
              <span className={cx("zr-chart-guide pointer-events-none absolute inset-y-0 left-0 w-0 border-l border-dashed border-border-strong", FADE)} style={{ transform: `translateX(${guideX}px)`, opacity: presence * 0.6 }} aria-hidden />
              {series.map((s) => (
                <span key={`rest-${s.name}`}>
                  <span className={cx(DOT, "zr-chart-dot-halo -top-2 -left-2 size-4 border-4 bg-clip-padding")} style={{ transform: `translate(${x(forecast?.from ?? last)}px, ${y(s.values[forecast?.from ?? last] ?? 0)}px)`, opacity: 1 - presence, background: forecast ? "var(--color-now)" : s.color }} aria-hidden />
                  <span className={DOT} style={{ transform: `translate(${guideX}px, ${y(valueBetween(s.values, columns > 1 ? (guideX / w) * last : 0))}px)`, opacity: presence, background: s.color }} aria-hidden />
                </span>
              ))}
            </>
          )}
          {w > 0 && tip !== undefined && (
            <div className={cx("zr-chart-tip pointer-events-none absolute top-2 left-0 flex flex-col gap-1.5 rounded-menu border border-border-floating bg-float px-3 py-2.5 tabular-nums shadow-float", FADE)} style={{ width: TIP_W, transform: `translateX(${tipLeft}px)`, opacity: presence }} aria-hidden>
              <span className="zr-chart-tip-head text-fg-muted">{labels[tip]}</span>
              {series.map((s) => (
                <span key={s.name} className="zr-chart-tip-row flex items-center gap-2">
                  <i className="size-2 flex-none rounded-full" style={{ background: s.color }} />
                  <span className="zr-chart-tip-name min-w-0 flex-1 truncate text-fg-secondary">{s.name}</span>
                  <b className="flex-none font-medium">{tipAt(s, tip, show)}</b>
                </span>
              ))}
              {total !== undefined && series.length > 1 && (
                <span className="zr-chart-tip-total flex border-t border-border pt-1.5 text-fg-muted">
                  <span className="flex-1">{total}</span>
                  <b className="flex-none font-semibold text-fg">{show(sum)}</b>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="zr-chart-xaxis relative h-5.5 flex-none" style={{ marginLeft: axisWidth }} aria-hidden>
        {shownTicks.map((i) => {
          const strong = live === i || mark === i
          const free = x(i) - label_w / 2
          const left = Math.min(Math.max(free, 0), Math.max(w - label_w, 0))
          // Held at an end, the label starts (or stops) under its point instead of beside it.
          const side = left > free ? "text-left" : left < free ? "text-right" : "text-center"
          return <span key={i} className={cx("zr-chart-tick absolute top-0 left-0 whitespace-nowrap text-fg-dim", side, strong && "zr-chart-tick-strong font-medium text-fg")} style={{ width: label_w, transform: `translateX(${left}px)` }}>{labels[i]}</span>
        })}
      </div>
      {series.length > 1 && (
        <ul className="zr-chart-legend m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-fg-secondary" style={{ marginLeft: axisWidth }}>
          {series.map((s) => <li key={s.name} className="flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: s.color }} />{s.name}</li>)}
        </ul>
      )}
    </div>
  )
}

import { useEffect, useRef } from "react"
import { cx } from "../cx.ts"
import { type Cell, centre, dab, FADE_MS, outline, pitch, RAMP, rowStep, shade, sweep, wave } from "./hive-rules"

type Lit = Cell & { path: Path2D; r: number; v: number; t: number }
type Ring = Cell & { t: number }

type Palette = { bg: string; clear: string; line: string; ramp: string[] }

/** A design-token colour as the canvas can paint it: the browser resolves var() and color-mix() on a probe element. */
function resolve(host: HTMLElement, expr: string): string {
  const probe = document.createElement("span")
  probe.style.color = expr
  host.appendChild(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}
const INTRO_MS = 1550
// The calm variant is nearly the colour of the page: a hairline grid and, where the pointer passes, a faint lift in the
// text colour. No accent.
const CALM_LINE = "color-mix(in srgb, var(--color-text) 3.5%, transparent)"
const CALM_LIT = "color-mix(in srgb, var(--color-text) 14%, transparent)"

function trace(c: CanvasRenderingContext2D, cell: Cell, s: number) {
  const [first, ...rest] = outline(cell, s)
  c.beginPath()
  c.moveTo(first![0], first![1])
  for (const [x, y] of rest) c.lineTo(x, y)
  c.closePath()
}

/** The dim honeycomb, fading out toward the middle where the form sits. Painted once per size. */
function paintBase(width: number, height: number, ratio: number, s: number, palette: Palette, calm: boolean): HTMLCanvasElement {
  const base = document.createElement("canvas")
  base.width = width * ratio
  base.height = height * ratio
  const c = base.getContext("2d")!
  c.scale(ratio, ratio)
  c.lineWidth = 0.65
  c.fillStyle = palette.bg
  c.strokeStyle = palette.line
  for (let row = 0; row < height / rowStep(s) + 2; row++) {
    for (let col = 0; col < width / s + 2; col++) {
      trace(c, centre(s, col, row), s)
      if (!calm) c.fill()
      c.stroke()
    }
  }
  if (!calm) {
    const fade = c.createRadialGradient(width / 2, height * 0.46, 0, width / 2, height * 0.46, Math.min(width, height) * 0.33)
    fade.addColorStop(0, palette.bg)
    fade.addColorStop(1, palette.clear)
    c.fillStyle = fade
    c.fillRect(0, 0, width, height)
  }
  return base
}

/**
 * The backdrop of the sign-in screens: a honeycomb. On load a stroke of light sweeps across; after that the cells
 * under the pointer light up on a ramp from deep navy to pale cyan and fade out slowly behind it, some only as outlines;
 * a press sends a ring across the panel. Idle, nothing is drawn but the still base.
 */
export function Hive({ calm = false, className }: { calm?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current
    const frame = box.current
    const c = el?.getContext("2d")
    if (!el || !frame || !c) return // no canvas (jsdom): the form works without the backdrop
    const palette: Palette = { bg: resolve(frame, "var(--color-bg-frame)"),
      clear: resolve(frame, "color-mix(in srgb, var(--color-bg-frame) 0%, transparent)"), line: resolve(frame, calm ? CALM_LINE : "var(--color-border)"),
      ramp: (calm ? RAMP.map(() => CALM_LIT) : RAMP).map((expr) => resolve(frame, expr))
    }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)")
    let base: HTMLCanvasElement | null = null
    let grid: Lit[][] = []
    const active = new Set<Lit>()
    let rings: Ring[] = []
    let s = 14
    let width = 0
    let height = 0
    let ratio = 1
    let queued = 0
    let demo = !calm
    let last: Cell | null = null
    let tip: Cell | null = null
    let start = performance.now()

    const light = (a: Lit, v: number, t: number) => {
      if (v < 0.065) return
      a.v = Math.max(v, a.v * Math.max(0, 1 - (t - a.t) / FADE_MS))
      a.t = t
      active.add(a)
    }
    const touch = (x: number, y: number, t: number) => {
      for (let row = Math.floor(y / rowStep(s)) - 5; row <= y / rowStep(s) + 5; row++) {
        for (let col = Math.floor(x / s) - 5; col <= x / s + 5; col++) {
          const a = grid[row]?.[col]
          if (a) light(a, dab(Math.hypot(a.x - x, a.y - y) / s, a.r), t)
        }
      }
    }
    const drag = (x: number, y: number, t: number) => {
      const from = last ?? { x, y }
      const n = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / s))
      for (let i = 1; i <= n; i++) touch(from.x + ((x - from.x) * i) / n, from.y + ((y - from.y) * i) / n, t)
      last = { x, y }
    }

    const draw = (t: number) => {
      queued = 0
      if (!base) return
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, el.width, el.height)
      c.drawImage(base, 0, 0)
      c.setTransform(ratio, 0, 0, ratio, 0, 0)
      c.lineWidth = 0.65
      if (demo) {
        const u = reduce.matches ? 1 : Math.min(1, Math.max(0, (t - start) / INTRO_MS))
        for (let k = 0; k <= 160; k++) {
          const f = k / 160
          if (f > u) break
          const p = sweep(f, width, height)
          if (!reduce.matches) touch(p.x, p.y, t - (u - f) * 1110)
        }
        if (u === 1) {
          demo = false
          last = null
        }
      }
      if (tip) touch(tip.x, tip.y, t)
      rings = rings.filter((o) => {
        const radius = ((t - o.t) * Math.max(width, height)) / 1050
        if (radius > Math.hypot(width, height) + 80) return false
        for (const row of grid) for (const a of row) light(a, wave(Math.hypot(a.x - o.x, a.y - o.y), radius, s, a.r), t)
        return true
      })
      const span = reduce.matches ? 180 : FADE_MS
      for (const a of active) {
        const v = a.v * (1 - (t - a.t) / span)
        if (v <= 0) {
          a.v = 0
          active.delete(a)
          continue
        }
        const { step, alpha } = shade(v)
        const fill = palette.ramp[step]!
        c.globalAlpha = calm ? alpha * 0.5 : alpha
        if (a.r < 0.29 && v < 0.83) {
          c.strokeStyle = fill
          c.stroke(a.path)
        } else {
          c.fillStyle = fill
          c.fill(a.path)
        }
      }
      c.globalAlpha = 1
      if (demo || rings.length || (!tip && active.size) || [...active].some((a) => a.t < t && a.t > t - FADE_MS)) wake()
    }
    const wake = () => {
      if (!queued) queued = requestAnimationFrame(draw)
    }

    const size = () => {
      const rect = frame.getBoundingClientRect()
      width = rect.width
      height = rect.height
      ratio = Math.min(window.devicePixelRatio || 1, 2)
      s = pitch(width)
      el.width = width * ratio
      el.height = height * ratio
      base = paintBase(width, height, ratio, s, palette, calm)
      grid = Array.from({ length: Math.floor(height / rowStep(s)) + 2 }, (_, row) =>
        Array.from({ length: Math.floor(width / s) + 2 }, (_, col) => {
          const cell = centre(s, col, row)
          const path = new Path2D()
          for (const [x, y] of outline(cell, s)) path.lineTo(x, y)
          path.closePath()
          return { ...cell, path, r: Math.random(), v: 0, t: 0 }
        })
      )
      active.clear()
      rings = []
      last = tip = null
      start = performance.now()
      wake()
    }
    // The page's own pointer, not the canvas's: the backdrop sits under the content and must not take its clicks.
    const local = (e: PointerEvent) => {
      const rect = frame.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      return { x, y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height }
    }
    const leave = () => {
      last = tip = null
      wake()
    }
    const onMove = (e: PointerEvent) => {
      const p = local(e)
      if (!p.inside) return leave()
      demo = false
      tip = p
      drag(p.x, p.y, performance.now())
      wake()
    }
    const onDown = (e: PointerEvent) => {
      const p = local(e)
      if (!p.inside || reduce.matches) return
      rings = [...rings, { x: p.x, y: p.y, t: performance.now() }].slice(-3)
      wake()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerdown", onDown)
    document.documentElement.addEventListener("pointerleave", leave)
    const watch = new ResizeObserver(size)
    watch.observe(frame)
    size()
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerdown", onDown)
      document.documentElement.removeEventListener("pointerleave", leave)
      watch.disconnect()
      cancelAnimationFrame(queued)
    }
  }, [calm])

  return (
    <div ref={box} className={cx("pointer-events-none overflow-hidden", className)} aria-hidden>
      <canvas ref={canvas} className="size-full" />
    </div>
  )
}

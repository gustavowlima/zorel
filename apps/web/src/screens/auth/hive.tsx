import { cx } from "@zorel/ui"
import { type PointerEvent, useEffect, useRef } from "react"
import { type Cell, centre, outline, pitch, power, rowStep, shade, Z_TONES, zCells } from "./hive-rules"

type Spot = Cell & { t: number }

const BG = "#010205"
const GRID_LINE = "#0c1626"
const TRAIL_MS = 220
const PULSE_MS = 230

function trace(c: CanvasRenderingContext2D, cell: Cell, s: number) {
  const [first, ...rest] = outline(cell, s)
  c.beginPath()
  c.moveTo(first![0], first![1])
  for (const [x, y] of rest) c.lineTo(x, y)
  c.closePath()
}

/** The dim honeycomb, with the Z lit at its middle and the grid fading out around it. Painted once per size. */
function paintBase(width: number, height: number, ratio: number, s: number): HTMLCanvasElement {
  const base = document.createElement("canvas")
  base.width = width * ratio
  base.height = height * ratio
  const c = base.getContext("2d")!
  c.scale(ratio, ratio)
  c.lineWidth = 0.65
  c.fillStyle = BG
  c.strokeStyle = GRID_LINE
  for (let row = 0; row < height / rowStep(s) + 2; row++) {
    for (let col = 0; col < width / s + 2; col++) {
      trace(c, centre(s, col, row), s)
      c.fill()
      c.stroke()
    }
  }
  const fade = c.createRadialGradient(width / 2, height * 0.46, 0, width / 2, height * 0.46, Math.min(width, height) * 0.33)
  fade.addColorStop(0, BG)
  fade.addColorStop(1, "#01020500")
  c.fillStyle = fade
  c.fillRect(0, 0, width, height)
  // The Z is the logo, drawn on a coarser lattice of its own so it reads as a mark over the fine grid.
  const big = s * 2.6
  const col = Math.round(width / 2 / big) - 1
  const row = Math.round((height * 0.46) / rowStep(big)) - 1
  for (const cell of zCells(big, col, row)) {
    trace(c, cell, big)
    c.fillStyle = Z_TONES[cell.tone]
    c.fill()
  }
  return base
}

/**
 * The backdrop of the sign-in screens: the logo's honeycomb. Cells near the pointer light up on a ramp from deep navy to
 * pale cyan, a short trail follows it and a press sends a ripple. Idle, nothing is drawn but the still base.
 */
export function Hive({ className }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef<{ tip: Cell | null; trail: Spot[]; pulse: Spot | null; wake: () => void }>({ tip: null, trail: [], pulse: null, wake: () => {} })

  useEffect(() => {
    const el = canvas.current
    const frame = box.current
    if (!el || !frame) return
    const c = el.getContext("2d")
    if (!c) return // no canvas (jsdom): the form works without the backdrop
    let base: HTMLCanvasElement | null = null
    let s = 14
    let width = 0
    let height = 0
    let ratio = 1
    let queued = 0

    const draw = (now: number) => {
      queued = 0
      if (!base) return
      const me = state.current
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, el.width, el.height)
      c.drawImage(base, 0, 0)
      c.setTransform(ratio, 0, 0, ratio, 0, 0)
      const lit = new Map<string, { cell: Cell; v: number }>()
      const focus = (p: Cell | null, strength: number, radius: number) => {
        if (!p) return
        const row0 = Math.floor(p.y / rowStep(s))
        const col0 = Math.floor(p.x / s)
        for (let row = row0 - 7; row <= row0 + 8; row++) {
          for (let col = col0 - 7; col <= col0 + 8; col++) {
            const cell = centre(s, col, row)
            const v = strength * power(Math.hypot(cell.x - p.x, cell.y - p.y) / s, radius)
            const key = `${col}:${row}`
            if (v > 0.035) lit.set(key, { cell, v: Math.max(v, lit.get(key)?.v ?? 0) })
          }
        }
      }
      me.trail = me.trail.filter((p) => now - p.t < TRAIL_MS && (!me.tip || Math.hypot(p.x - me.tip.x, p.y - me.tip.y) < s * 6))
      for (const p of me.trail) focus(p, 0.55 * (1 - Math.max(0, now - p.t) / TRAIL_MS), 2.25)
      if (me.pulse) {
        const u = Math.max(0, now - me.pulse.t) / PULSE_MS
        if (u >= 1) me.pulse = null
        else focus(me.pulse, 1 - u, 5.1 + 1.4 * Math.sin(Math.PI * u))
      }
      focus(me.tip, 1, 5.1)
      for (const { cell, v } of lit.values()) {
        const { fill, alpha } = shade(v)
        c.globalAlpha = alpha
        c.fillStyle = fill
        trace(c, cell, s)
        c.fill()
      }
      c.globalAlpha = 1
      if (me.trail.length || me.pulse) wake()
    }
    const wake = () => {
      if (!queued) queued = requestAnimationFrame(draw)
    }
    state.current.wake = wake

    const size = () => {
      const rect = frame.getBoundingClientRect()
      width = rect.width
      height = rect.height
      ratio = Math.min(window.devicePixelRatio || 1, 2)
      s = pitch(width)
      el.width = width * ratio
      el.height = height * ratio
      base = paintBase(width, height, ratio, s)
      state.current.trail = []
      wake()
    }
    const watch = new ResizeObserver(size)
    watch.observe(frame)
    size()
    return () => {
      watch.disconnect()
      cancelAnimationFrame(queued)
    }
  }, [])

  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches
  const at = (e: PointerEvent) => {
    const rect = box.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const move = (e: PointerEvent) => {
    const me = state.current
    if (reduced()) return
    if (me.tip) me.trail.push({ ...me.tip, t: performance.now() })
    me.tip = at(e)
    me.wake()
  }
  const leave = () => {
    const me = state.current
    me.tip = me.pulse = null
    me.trail = []
    me.wake()
  }
  const press = (e: PointerEvent) => {
    move(e)
    if (!reduced()) {
      state.current.pulse = { ...at(e), t: performance.now() }
      state.current.wake()
    }
  }

  return (
    <div ref={box} onPointerMove={move} onPointerDown={press} onPointerLeave={leave} onPointerCancel={leave} className={cx("overflow-hidden", className)} aria-hidden>
      <canvas ref={canvas} className="size-full" />
    </div>
  )
}

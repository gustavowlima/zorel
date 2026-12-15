// The minimap, bottom left: every element as a small box and the visible part of the board as an outlined window. A press or a
// drag on it moves the view there. It draws on a tiny canvas whenever the board or the viewport changes (the UI state ticks).
import { boundsOf, byId, type Rect } from "@zorel/board-core"
import { useEffect, useRef } from "react"
import type { BoardController, UiState } from "./controller"
import { m } from "./messages"
import { visibleRect } from "./viewport"

const W = 168
const H = 112
const PAD = 8
/** Nothing to map until there is something on the board. */
const MIN_ELEMENTS = 1

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/** The world rectangle the map shows (the content and the window) and the scale that fits it in the box. */
function frame(controller: BoardController): { world: Rect; scale: number; boxes: Rect[]; view: Rect } {
  const shapes = byId(controller.shown)
  const boxes = controller.shown.elements.map((el) => boundsOf(el, shapes)).filter((b): b is Rect => !!b)
  const size = controller.size
  const view = visibleRect(controller.viewport, size.w, size.h)
  const world = boxes.reduce(union, view)
  return { world, scale: Math.min((W - PAD * 2) / Math.max(world.w, 1), (H - PAD * 2) / Math.max(world.h, 1)), boxes, view }
}

export function BoardMinimap({ controller, ui }: { controller: BoardController; ui: UiState }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext("2d")
    if (!el || !ctx) return
    const dpr = window.devicePixelRatio || 1
    el.width = W * dpr
    el.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const css = getComputedStyle(el)
    const colour = (name: string) => css.getPropertyValue(name).trim()
    const { world, scale, boxes, view } = frame(controller)
    const ox = (W - world.w * scale) / 2 - world.x * scale
    const oy = (H - world.h * scale) / 2 - world.y * scale
    ctx.fillStyle = colour("--color-border-strong")
    for (const b of boxes) ctx.fillRect(b.x * scale + ox, b.y * scale + oy, Math.max(b.w * scale, 2), Math.max(b.h * scale, 2))
    ctx.strokeStyle = colour("--color-accent")
    ctx.fillStyle = colour("--color-accent-soft")
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(view.x * scale + ox, view.y * scale + oy, view.w * scale, view.h * scale, 3)
    ctx.fill()
    ctx.stroke()
    // The UI state ticks on every viewport and board change: that is what redraws the map.
  }, [controller, ui])

  if (ui.count < MIN_ELEMENTS) return null

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const { world, scale } = frame(controller)
    const ox = (W - world.w * scale) / 2 - world.x * scale
    const oy = (H - world.h * scale) / 2 - world.y * scale
    controller.centerOn({ x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale })
  }

  return (
    <canvas
      ref={canvas}
      aria-label={m("minimap")}
      role="img"
      style={{ width: W, height: H }}
      className="brd-minimap animate-fade-in motion-reduce:animate-none absolute left-3 z-10 cursor-pointer touch-none rounded-card border border-border bg-surface"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e) }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e) }}
    />
  )
}

// Pan and zoom of the board, pure: a world point (x, y) shows at screen (x * zoom + panX, y * zoom + panY).
import type { Point, Rect } from "@zorel/board-core"

export interface Viewport { zoom: number; panX: number; panY: number }

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 8
/** Below this zoom pencil strokes are thinned and embed cards show no content (level of detail). */
export const DETAIL_ZOOM = 0.3

export const identity = (): Viewport => ({ zoom: 1, panX: 0, panY: 0 })
export const toScreen = (v: Viewport, p: Point): Point => ({ x: p.x * v.zoom + v.panX, y: p.y * v.zoom + v.panY })
export const toWorld = (v: Viewport, p: Point): Point => ({ x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom })
export const pan = (v: Viewport, dx: number, dy: number): Viewport => ({ ...v, panX: v.panX + dx, panY: v.panY + dy })

const clamp = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

/** Zooms by `factor` keeping the world point under the screen point `at` where it is. */
export const zoomAt = (v: Viewport, factor: number, at: Point): Viewport => {
  const zoom = clamp(v.zoom * factor)
  const k = zoom / v.zoom
  return { zoom, panX: at.x - (at.x - v.panX) * k, panY: at.y - (at.y - v.panY) * k }
}

/** The world rectangle a screen of `w` x `h` shows (what culling asks the spatial index for). */
export const visibleRect = (v: Viewport, w: number, h: number): Rect => ({ x: 0 - v.panX / v.zoom, y: 0 - v.panY / v.zoom, w: w / v.zoom, h: h / v.zoom })

/** The viewport that fits `box` in a screen of `w` x `h` with a margin and space below for the floating toolbar; an empty board shows the origin at 1:1. */
export const fit = (box: Rect | null, w: number, h: number, margin = 64, bottom = 0): Viewport => {
  if (!box || box.w <= 0 || box.h <= 0) return { zoom: 1, panX: w / 2, panY: h / 2 }
  const zoom = clamp(Math.min((w - margin * 2) / box.w, (h - margin * 2 - bottom) / box.h, 1.5))
  return { zoom, panX: (w - box.w * zoom) / 2 - box.x * zoom, panY: (h - bottom - box.h * zoom) / 2 - box.y * zoom }
}

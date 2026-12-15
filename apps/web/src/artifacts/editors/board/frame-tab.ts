// Where a frame's title tab is: the one geometry that drawing (draw-shape), hit testing (`tabAt`), the text field (`editingBox`)
// and the selection bar's clearance (`screenBox`) all read. Pure, in world units. The tab is a pill above the frame's top-left
// corner, as readable when zoomed out as at 100% (it grows with the zoom above it) and never wider than the frame.
import { type BoardElement, fixedPxOf, type Rect } from "@zorel/board-core"

type TabOf = Pick<BoardElement, "type" | "style" | "x" | "y" | "w">

/** Tab measures in tab pixels (one screen pixel at or below 100%): font, gap to the frame, text padding, room trimmed from the frame's width. */
export const FRAME_TAB = { font: 13, minHeight: 24, gap: 6, pad: 10, minRoom: 40, trim: 8, barClear: 2 } as const

/** World units per tab pixel: constant on screen below 100%, grows with the zoom above it. */
export const tabScale = (zoom: number): number => Math.max(1, 1 / zoom)

export interface FrameTab {
  /** The tab's box; `w` is the room it may take (the drawn pill is as wide as its text, up to that). */
  box: Rect
  /** The font size in world units, and `s` the world units per tab pixel. */
  px: number
  s: number
}

export const frameTab = (el: TabOf, zoom: number): FrameTab => {
  const s = tabScale(zoom)
  const font = fixedPxOf(el) ?? FRAME_TAB.font
  const h = Math.max(FRAME_TAB.minHeight, font + 11) * s
  const w = Math.max(FRAME_TAB.minRoom * s, el.w - FRAME_TAB.trim * s)
  return { box: { x: el.x, y: el.y - h - FRAME_TAB.gap * s, w, h }, px: font * s, s }
}

/** How far above a frame's top edge the tab and the bar's clearance reach, in world units. */
export const tabReach = (el: TabOf, zoom: number): number => {
  const t = frameTab(el, zoom)
  return el.y - t.box.y + FRAME_TAB.barClear * t.s
}

/** Whether `p` (world) is on the tab. */
export const onTab = (el: TabOf, zoom: number, p: { x: number; y: number }): boolean => {
  const { box } = frameTab(el, zoom)
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
}

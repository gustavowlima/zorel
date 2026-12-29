// Where a frame's title is: the one geometry that drawing (draw-shape), hit testing (`tabAt`), the text field (`editingBox`)
// and the selection bar's clearance (`screenBox`) all read. Pure, in world units. Near 100% and above it is a pill over the
// frame's top-left corner; zoomed out it is bare text there, shrunk to the room left so it covers no neighbour. Never wider than
// the frame (the pill keeps a small minimum).
import { type BoardElement, fixedPxOf, type Rect, type SpatialIndex } from "@zorel/board-core"

type TabOf = Pick<BoardElement, "id" | "type" | "style" | "x" | "y" | "w">
/** The scene around a frame, to find what is above it. */
export interface Around { index: SpatialIndex; shapes: ReadonlyMap<string, BoardElement> }

/** Tab measures in tab pixels (one screen pixel at or below 100%): font, gap to the frame, text padding, room trimmed from the frame's width. */
export const FRAME_TAB = { font: 13, minHeight: 24, gap: 6, pad: 10, minRoom: 40, trim: 8, barClear: 2 } as const
/** Below this zoom the pill's background and border are dropped: it would be larger than what it names. */
export const PILL_ZOOM = 0.6
/** The bare title, in the same pixels: line height as a share of the font, and the gap to the frame. */
const BARE = { line: 1.3, gap: 3 } as const

/** World units per tab pixel: constant on screen below 100%, grows with the zoom above it. */
export const tabScale = (zoom: number): number => Math.max(1, 1 / zoom)

export interface FrameTab {
  /** The title's box; `w` is the room it may take (the drawn pill is as wide as its text, up to that). */
  box: Rect
  /** The font size in world units, `s` the world units per tab pixel and `pad` the space before the text. */
  px: number
  s: number
  pill: boolean
  pad: number
}

/** The free height above a frame: down from the lowest thing over it, or from the top edge of the frame it sits in. Connectors may cross a title. */
const roomAbove = (el: TabOf, reach: number, { index, shapes }: Around): number => {
  let room = reach
  for (const id of index.query({ x: el.x, y: el.y - reach, w: el.w, h: reach })) {
    const o = shapes.get(id)!
    if (o.id === el.id || o.type === "arrow" || o.y >= el.y || o.x >= el.x + el.w || o.x + o.w <= el.x) continue
    const bottom = o.y + o.h
    room = Math.min(room, el.y - (o.type === "frame" && bottom > el.y ? o.y : Math.min(bottom, el.y)))
  }
  return room
}

export const frameTab = (el: TabOf, zoom: number, around?: Around): FrameTab => {
  const font = fixedPxOf(el) ?? FRAME_TAB.font
  if (zoom >= PILL_ZOOM) {
    const s = tabScale(zoom)
    const h = Math.max(FRAME_TAB.minHeight, font + 11) * s
    const w = Math.max(FRAME_TAB.minRoom * s, el.w - FRAME_TAB.trim * s)
    return { box: { x: el.x, y: el.y - h - FRAME_TAB.gap * s, w, h }, px: font * s, s, pill: true, pad: FRAME_TAB.pad * s }
  }
  // Constant on screen while there is room, else as big as fits, never under its own world size.
  const natural = font * BARE.line + BARE.gap
  const full = tabScale(zoom)
  const s = around ? Math.max(1, Math.min(full, roomAbove(el, natural * full, around) / natural)) : full
  return { box: { x: el.x, y: el.y - natural * s, w: el.w, h: font * BARE.line * s }, px: font * s, s, pill: false, pad: 0 }
}

/** How far above a frame's top edge the title and the bar's clearance reach, in world units. */
export const tabReach = (el: TabOf, zoom: number, around?: Around): number => {
  const t = frameTab(el, zoom, around)
  return el.y - t.box.y + FRAME_TAB.barClear * t.s
}

/** Whether `p` (world) is on the title. */
export const onTab = (el: TabOf, zoom: number, p: { x: number; y: number }, around?: Around): boolean => {
  // The unshrunk title first: a pointer move asks every frame, and only one near it needs the neighbours looked up.
  const full = frameTab(el, zoom).box
  if (p.x < full.x || p.x > full.x + full.w || p.y < full.y || p.y > el.y) return false
  const { box } = around ? frameTab(el, zoom, around) : { box: full }
  return p.y >= box.y && p.y <= box.y + box.h
}

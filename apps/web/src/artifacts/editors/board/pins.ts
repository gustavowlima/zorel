// Comment pins, pure: where the pin of a thread sits on the board, which pin a point hits, and which threads lost their target.
// A pin is never part of the scene: it is drawn on the overlay, its size is constant on screen, and its place is derived from the
// anchor's element or frame id every time (so it follows a moved or resized element) or from its world point on empty canvas.
import { type BoardElement, boundsOf, type Point, type Rect } from "@zorel/board-core"
import type { Anchor, Thread } from "@zorel/client"

export type BoardAnchor = Extract<Anchor, { kind: "board" }>

/** What a pin needs of a thread. */
export interface PinThread { id: string; anchor: BoardAnchor; replies: number; resolved: boolean; /** The target is gone: the pin stays where it was last seen (see `keepOrphans`). */ orphan?: boolean }
/** A pin to draw: `at` is the centre of its bubble in world units; its sharp corner (bottom left) touches the target. */
export interface Pin { id: string; at: Point; replies: number; resolved: boolean; orphan?: boolean }

/** Radius of the bubble, in screen pixels (avatar sized: 24 px across). */
export const PIN_R = 12
/** Extra screen pixels around the bubble that still count as a hit. */
const SLOP = 3
/** Gap between two pins on the same target, in screen pixels. */
const STACK_GAP = 4
const ASSUMED_CHAR = 7.2 // px per character of a frame title at 13 px, for the tab end (the pill is measured only when drawn)

type Shapes = ReadonlyMap<string, BoardElement>
const TIP: Readonly<Record<"element" | "frame" | "point", (a: BoardAnchor, shapes: Shapes, zoom: number) => Point | null>> = {
  // Where the comment was placed (the click) while the element is there; else the top right corner of the element (a connector: of its box).
  element: (a, shapes) => { const el = shapes.get(a.element!); const b = el && boundsOf(el, shapes); return b ? (a.point ? { x: a.point.x, y: a.point.y } : { x: b.x + b.w, y: b.y }) : null },
  // The end of the frame's title tab; a frame without a title has no tab, so its top left corner.
  frame: (a, shapes, zoom) => {
    const el = shapes.get(a.frame!)
    if (!el || el.type !== "frame") return null
    const s = Math.max(1, 1 / zoom)
    const room = Math.max(40 * s, el.w - 8 * s)
    const w = el.text ? Math.min(room, (20 + el.text.length * ASSUMED_CHAR) * s) : 0
    return { x: el.x + w, y: el.y - 6 * s }
  },
  point: (a) => (a.point ? { x: a.point.x, y: a.point.y } : null)
}

/** Which part of the anchor says where it points. An element or a frame says whether the pin still has a target; where it is drawn is the point when there is one. */
const targetOf = (a: BoardAnchor): keyof typeof TIP => (a.element !== undefined ? "element" : a.frame !== undefined ? "frame" : "point")

/** The point a thread points at (where the sharp corner of its pin goes), or null when the element or frame is gone. */
export const tipOf = (a: BoardAnchor, shapes: Shapes, zoom: number): Point | null => TIP[targetOf(a)](a, shapes, zoom)

/** The board threads whose element or frame is no longer on the board (a point never goes). The comments host tells the engine which of them changed. */
export const goneThreads = (threads: readonly Pick<Thread, "id" | "anchor">[], shapes: Shapes): ReadonlySet<string> =>
  new Set(threads.flatMap((t) => (t.anchor.kind === "board" && tipOf(t.anchor, shapes, 1) === null ? [t.id] : [])))

/** Takes the board threads out of a thread list (one whose target is gone draws no pin: `pinsOf` skips it); `showResolved` also keeps the resolved ones, `keep` always stays. */
export const pinThreads = (threads: readonly Thread[], showResolved: boolean, keep: string | null): PinThread[] =>
  [...threads].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).flatMap((t) => (t.anchor.kind === "board" && (showResolved || t.status === "open" || t.id === keep) ? [{ id: t.id, anchor: t.anchor, replies: Math.max(0, t.count - 1), resolved: t.status === "resolved" }] : []))

/**
 * A pin whose target is gone stays on the board (dim, dashed) so the thread can still be found, resolved or deleted from there:
 * at the last place its target was seen (`seen`, kept by the caller for the session), else at the anchor's own point (the click that
 * made it), else it has no place and `pinsOf` skips it (the panel still lists it). Updates `seen` for the pins whose target exists.
 */
export const keepOrphans = (pins: readonly PinThread[], shapes: Shapes, zoom: number, seen: Map<string, Point>): PinThread[] => {
  let any = false
  const out = pins.map((t) => {
    const tip = tipOf(t.anchor, shapes, zoom)
    if (tip) return (seen.set(t.id, tip), t)
    const at = seen.get(t.id) ?? t.anchor.point
    if (!at) return t
    any = true
    return { ...t, anchor: { kind: "board", v: 1, point: { x: at.x, y: at.y } } as BoardAnchor, orphan: true }
  })
  return any ? out : (pins as PinThread[])
}

const inside = (c: Point, v: Rect, margin: number): boolean => c.x >= v.x - margin && c.x <= v.x + v.w + margin && c.y >= v.y - margin && c.y <= v.y + v.h + margin

/**
 * The pins to draw: one per thread whose target exists, culled to `view` (world rectangle). Pins on the same target stand side by
 * side, the oldest first (the order of `threads`), so none hides another. `active` is last, so it draws on top.
 */
export const pinsOf = (threads: readonly PinThread[], shapes: Shapes, zoom: number, view?: Rect, active?: string | null): Pin[] => {
  const px = 1 / zoom
  const taken = new Map<string, number>()
  const pins: Pin[] = []
  for (const t of threads) {
    const tip = tipOf(t.anchor, shapes, zoom)
    if (!tip) continue
    const key = `${tip.x},${tip.y}`
    const n = taken.get(key) ?? 0
    taken.set(key, n + 1)
    const at = { x: tip.x + (PIN_R + n * (2 * PIN_R + STACK_GAP)) * px, y: tip.y - PIN_R * px }
    if (!view || inside(at, view, (PIN_R + 8) * px)) pins.push({ id: t.id, at, replies: t.replies, resolved: t.resolved, ...(t.orphan && { orphan: true }) })
  }
  return active ? [...pins.filter((p) => p.id !== active), ...pins.filter((p) => p.id === active)] : pins
}

/** The topmost pin whose bubble holds the world point `p`. */
export const pinAt = (pins: readonly Pin[], p: Point, zoom: number): Pin | null => {
  const r = (PIN_R + SLOP) / zoom
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i]!
    if (Math.hypot(p.x - pin.at.x, p.y - pin.at.y) <= r) return pin
  }
  return null
}

/** The anchor a click at `p` makes: the element or frame hit (with a short quote of its text and the click point, both kept for when it is gone), else the world point of the click. */
export const anchorFor = (target: Pick<BoardElement, "id" | "type" | "text"> | null, p: Point): BoardAnchor => {
  const point = { x: Math.round(p.x), y: Math.round(p.y) }
  if (!target) return { kind: "board", v: 1, point }
  const quote = quoteOfElement(target)
  return { kind: "board", v: 1, [target.type === "frame" ? "frame" : "element"]: target.id, point, ...(quote ? { quote } : {}) }
}

/** The sharp corner of a pin whose bubble is centred on `centre`: the inverse of the place `pinsOf` gives a pin standing alone. */
export const tipFromCentre = (centre: Point, zoom: number): Point => ({ x: centre.x - PIN_R / zoom, y: centre.y + PIN_R / zoom })

/**
 * The anchor of a pin dropped with its corner at `tip`: it keeps its element when it is released over that same element (the point
 * then says where on it), else it is a plain point on the canvas. A frame's pin always sits at its title tab, so it cannot be dropped
 * anywhere on the frame: that one becomes a point too.
 */
export const droppedAnchor = (old: BoardAnchor, over: Pick<BoardElement, "id" | "type" | "text"> | null, tip: Point): BoardAnchor =>
  anchorFor(over && over.type !== "frame" && over.id === old.element ? over : null, tip)

/** A short text of what an element holds, for the quote an anchor keeps (shown when the target is gone). */
export const quoteOfElement = (el: Pick<BoardElement, "type" | "text">): string => el.text.replace(/\s+/g, " ").trim().slice(0, 80)

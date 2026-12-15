// The sessions that follow a grab of a connector, all built on one: `dragEnd`, "drag one end of a connector". The pointer is
// the end (a free point), and over an item (generous slop) it is that item's nearest side, highlighted on the overlay; the
// release keeps what the end was. The Arrow tool, a "+" dot and an end handle are three ways of starting it; the segment pills are plain drags of the manual route (`via`). One gesture is one undo step, and Esc cancels (`Session.cancel`).
import { type ArrowEnd, type Board, type BoardElement, byId, curveBend, facing, GAP, moveSegment, type Point, type Rect, routeArrow, SpatialIndex, viaOf } from "@zorel/board-core"
import type { BoardController } from "./controller"
import { type Anchor, type Grab, pathHandles } from "./connector-handles"
import { newElement } from "./edit-ops"
import type { PlusSide } from "./handles"
import type { Session } from "./tools"

/** How far from an item a dragged end still glues to it, in screen pixels. */
export const GLUE_SLOP_PX = 14
/** A press on a "+" dot that moves less than this (screen pixels) is a click: it spawns a connected copy. */
export const CLICK_PX = 4
/** Gap between an item and the copy a click on its "+" dot spawns (world units). */
export const SPAWN_GAP = 48

const NORMAL: Readonly<Record<PlusSide, Point>> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }
const OPPOSITE: Readonly<Record<PlusSide, PlusSide>> = { top: "bottom", right: "left", bottom: "top", left: "right" }
const NOTHING: ReadonlySet<string> = new Set()
const NO_BOX = { x: 0, y: 0, w: 0, h: 0 }
/** What never glues a connector, and never blocks a spawned copy. */
const NOT_A_TARGET: ReadonlySet<BoardElement["type"]> = new Set(["arrow", "freehand"])
const NOT_AN_OBSTACLE: ReadonlySet<BoardElement["type"]> = new Set(["arrow", "frame"])

export interface Landing { end: ArrowEnd; anchor: Anchor | null }

/** Where a connector end dropped at `p` lands: glued to the nearest side of the item under it (slop included), else the free point. Alt/Option or Mod held: always the point. */
export const endAt = (c: BoardController, p: Point, exclude: ReadonlySet<string> = NOTHING): Landing => {
  const id = c.noSnap ? null : c.hit(p, GLUE_SLOP_PX, (el) => !NOT_A_TARGET.has(el.type) && !exclude.has(el.id))
  const el = id ? c.elementAt(id) : undefined
  if (!el) return { end: p, anchor: null }
  const box = { x: el.x, y: el.y, w: el.w, h: el.h }
  const side = facing(box, p)
  return { end: { shape: el.id, side }, anchor: { box, side } }
}

/** Whether the pointer moved far enough from `a` to `b` (screen pixels) to count as a drag, not a click. */
const dragged = (c: BoardController, a: Point, b: Point): boolean => Math.hypot(b.x - a.x, b.y - a.y) * c.viewport.zoom >= CLICK_PX

const withElement = (board: Board, el: BoardElement): Board => ({ ...board, elements: board.elements.map((e) => (e.id === el.id ? el : e)) })

export interface EndDrag {
  /** The connector with its moving end at `end`. */
  build(end: ArrowEnd): BoardElement
  /** Items the end may not glue to. */
  exclude?: ReadonlySet<string>
  /** Edit the connector that is already there (a draft, one commit) instead of creating it on release (a ghost shows meanwhile). */
  edit?: boolean
  /** Whether the finished connector is worth keeping (default: always). */
  keep?(end: ArrowEnd): boolean
  /** The origin of the new connector: given, a kept connector that ends on empty canvas asks for a shape there (`onConnectorDrop`). */
  dropFrom?: ArrowEnd
}

/** What a connector released on empty canvas offers: the id, the release point (world), the same in host pixels, and the side of the new shape that faces the connector. */
export interface ConnectorDrop { connectorId: string; at: Point; screen: Point; side: PlusSide }

/** The side of a shape at `at` that faces a connector coming from `from`: the one opposite the dominant direction of travel. */
const dropSide = (c: BoardController, from: ArrowEnd, at: Point): PlusSide => {
  const el = "shape" in from ? c.elementAt(from.shape) : undefined
  const o = el ? { x: el.x + el.w / 2, y: el.y + el.h / 2 } : (from as Point)
  const dx = at.x - o.x, dy = at.y - o.y
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "left" : "right") : dy >= 0 ? "top" : "bottom"
}

/** Drag one end of a connector, pressed at `p`. `move` follows the pointer; `up` creates or commits (once); `cancel` puts everything back. */
export const dragEnd = (c: BoardController, p: Point, o: EndDrag): Session & { cancel(): void } => {
  const base = c.board
  let moved = false
  const show = (end: ArrowEnd): void => {
    moved = true
    const el = o.build(end)
    if (o.edit) c.setDraft(withElement(base, el))
    else c.setGhost(el)
  }
  const stop = (): void => { c.setAnchor(null); if (!o.edit) c.setGhost(null) }
  return {
    move(q) {
      const { end, anchor } = endAt(c, q, o.exclude)
      show(end)
      c.setAnchor(anchor)
    },
    up(q, screen) {
      const { end } = endAt(c, q, o.exclude)
      stop()
      if (o.edit && !moved && !dragged(c, p, q)) return // a click on the handle changes nothing
      if (o.keep && !o.keep(end)) { if (o.edit) c.cancelDraft(base); return }
      if (o.edit) { c.setDraft(withElement(base, o.build(end))); c.commitDraft(); return }
      const made = o.build(end)
      c.create(made)
      if (o.dropFrom && !("shape" in end) && !c.noSnap) c.connectorDrop({ connectorId: made.id, at: q, screen, side: dropSide(c, o.dropFrom, q) })
    },
    cancel() { stop(); if (o.edit) c.cancelDraft(base) }
  }
}

/** The arrow tool (and anything starting a new connector) keeps a connector only when it joins two different things, or runs a visible length. */
export const endsApart = (c: BoardController, from: ArrowEnd, to: ArrowEnd): boolean => {
  if ("shape" in from && "shape" in to) return from.shape !== to.shape
  if ("shape" in from || "shape" in to) return true
  return Math.hypot(to.x - from.x, to.y - from.y) * c.viewport.zoom >= 12
}

/** A new connector element (styled with the arrow tool's options) from `from` to `to`. */
export const connectorOf = (c: BoardController, id: string, from: ArrowEnd, to: ArrowEnd): BoardElement => ({ ...c.styled(newElement("arrow", NO_BOX, id)), from, to })

// ---- the three starts ------------------------------------------------------------------------------------------------

/** The first free box for a copy of `src` beyond `side`, sliding along the side until nothing stands in it. */
const spawnBox = (board: Board, src: BoardElement, side: PlusSide): Rect => {
  const n = NORMAL[side]
  const index = new SpatialIndex(board)
  const shapes = byId(board)
  const at = (k: number): Rect => ({ x: src.x + n.x * (src.w + SPAWN_GAP) + Math.abs(n.y) * k, y: src.y + n.y * (src.h + SPAWN_GAP) + Math.abs(n.x) * k, w: src.w, h: src.h })
  const free = (r: Rect): boolean => !index.query(r).some((id) => !NOT_AN_OBSTACLE.has(shapes.get(id)!.type))
  const step = (n.x !== 0 ? src.h : src.w) + GAP
  return [0, 1, -1, 2, -2, 3, -3].map((k) => at(k * step)).find(free) ?? at(0)
}

/** A click on a "+" dot: a copy of the item (kind, colour, size) beyond that side, joined by a connector, selected; one undo step. */
export const spawnConnected = (c: BoardController, src: BoardElement, side: PlusSide): void => {
  const board = c.board
  const id = c.newId()
  const item: BoardElement = { ...src, ...spawnBox(board, src, side), id, text: "" }
  delete item.locked
  delete item.groupId
  const link = connectorOf(c, c.newId(), { shape: src.id, side }, { shape: id, side: OPPOSITE[side] })
  c.commit({ ...board, elements: [...board.elements, item, link] })
  c.select([id])
}

type Of<K extends Grab["kind"]> = Extract<Grab, { kind: K }>

/** A press on a "+" dot: a click spawns a connected copy, a drag pulls a connector out of that side. */
const fromDot = (c: BoardController, g: Of<"plus">, p: Point): Session => {
  const src = c.elementAt(g.id)!
  const from: ArrowEnd = { shape: src.id, side: g.side }
  const id = c.newId()
  const inside = (q: Point): boolean => q.x >= src.x && q.x <= src.x + src.w && q.y >= src.y && q.y <= src.y + src.h
  const drag = dragEnd(c, p, { exclude: new Set([src.id]), build: (to) => connectorOf(c, id, from, to), keep: (to) => "shape" in to || !inside(to), dropFrom: from })
  let moved = false
  return {
    move(q, screen) {
      if (!moved && !dragged(c, p, q)) return
      moved = true
      drag.move(q, screen)
    },
    // A fast drag may reach `up` with no `move` before it: the distance decides too.
    up(q, screen) { if (moved || dragged(c, p, q)) drag.up(q, screen); else spawnConnected(c, src, g.side) },
    cancel() { drag.cancel() }
  }
}

/** A press on an end handle of the selected connector: that end follows the pointer; the other stays. The manual route no longer fits the new ends, so it goes. */
const fromEnd = (c: BoardController, g: Of<"end">, p: Point): Session => {
  const arrow = c.elementAt(g.id)!
  return dragEnd(c, p, { edit: true, build: (end) => withoutVia({ ...arrow, [g.end]: end }) })
}

const withoutVia = (el: BoardElement): BoardElement => {
  if (!el.via) return el
  const rest = { ...el }
  delete rest.via
  return rest
}

/** A press on a curved connector's knob (stored as `bend`): the midpoint goes through the pointer, keeping the offset it was grabbed at. */
const fromKnob = (c: BoardController, g: Of<"bend">, p: Point): Session & { cancel(): void } => {
  const base = c.board
  const arrow = c.elementAt(g.id)!
  const shapes = byId(base)
  const at = pathHandles(routeArrow(arrow, shapes), c.viewport.zoom).find((h) => h.axis === "curve")?.at ?? p
  const [dx, dy] = [at.x - p.x, at.y - p.y]
  const to = (q: Point): void => {
    const bend = curveBend(arrow, shapes, { x: q.x + dx, y: q.y + dy })
    if (bend !== null) c.setDraft(withElement(base, { ...arrow, bend }))
  }
  return { move: to, up(q) { to(q); c.commitDraft() }, cancel() { c.cancelDraft(base) } }
}

/** The element with the path `pts` stored as its manual route; a path with no corner is the straight run, i.e. nothing to store. */
const routed = (el: BoardElement, pts: ReadonlyArray<Point>): BoardElement => {
  const via = viaOf(pts)
  return via.length ? { ...el, route: "elbow", via } : withoutVia(el)
}

/** A press on an elbow's pill: that segment follows the pointer across its direction, one undo step. A click changes nothing. */
const fromSegment = (c: BoardController, g: Of<"segment">, p: Point): Session & { cancel(): void } => {
  const base = c.board
  const arrow = c.elementAt(g.id)!
  const start = routeArrow(arrow, byId(base))?.points ?? []
  let moved = false
  const to = (q: Point): void => {
    const delta = g.axis === "x" ? q.x - p.x : q.y - p.y
    if (!moved && !dragged(c, p, q)) return
    moved = true
    c.setDraft(withElement(base, routed(arrow, moveSegment(start, g.index, delta))))
  }
  return { move: to, up(q) { to(q); if (moved) c.commitDraft() }, cancel() { c.cancelDraft(base) } }
}

const STARTS: { [K in Grab["kind"]]: (c: BoardController, g: Of<K>, p: Point) => Session } = { plus: fromDot, end: fromEnd, bend: fromKnob, segment: fromSegment }

/** The session for a grab of the selected item's handle. */
export const startGrab = (c: BoardController, g: Grab, p: Point): Session => (STARTS[g.kind] as (c: BoardController, g: Grab, p: Point) => Session)(c, g, p)

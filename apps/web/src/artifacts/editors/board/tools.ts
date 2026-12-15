// One entry per tool, in a table (no chain on the tool name): what a pointer press does under it. A press starts a
// `Session` that follows the pointer until it is released. Tools only talk to the controller.
import { type ElementType, isLocked, type Point } from "@zorel/board-core"
import { connectorOf, dragEnd, endAt, endsApart, startGrab } from "./connector-drag"
import type { BoardController, Tool } from "./controller"
import { boxOf, defaultBox, moveElements, newElement, rectOf, reparent, resizeElement, strokeOf } from "./edit-ops"
import { handleAt, resize } from "./handles"
import { droppedAnchor, type Pin, tipFromCentre } from "./pins"
import { draggedHandle, snapMoved, snapResized } from "./snap-session"

/** `p` is the pointer in board coordinates, `screen` in host pixels (panning works in those). */
/** `cancel` (Esc during the drag) puts back what the drag changed; sessions without it just end. */
export interface Session { move(p: Point, screen: Point): void; up(p: Point, screen: Point): void; cancel?(): void }
export interface ToolDef { cursor: string; /** The element type a click with this tool inserts (the placement preview shows it). */ makes?: ElementType; down(c: BoardController, p: Point, ev: { shiftKey: boolean; screen: Point }): Session | null }

const MOVED = 3 // screen pixels before a press becomes a drag

const marquee = (c: BoardController, p: Point, keep: ReadonlySet<string>): Session => ({
  move(q) { const r = rectOf(p, q); c.setMarquee(r); c.select([...keep, ...c.marqueeIds(r)]) },
  up() { c.setMarquee(null) }
})

/** A press on a pin: a click opens its thread; a drag of more than PIN_DRAG screen pixels moves the pin (the author's or an editor's). */
const PIN_DRAG = 4
const pinPress = (c: BoardController, pin: Pin, p: Point): Session => {
  const old = c.pinAnchor(pin.id)
  if (!old || !c.canMovePin(pin.id)) return { move() {}, up() { c.openPin(pin.id) } }
  let tip: Point | null = null // set once the press has moved far enough to be a drag
  return {
    move(q) {
      if (!tip && Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom < PIN_DRAG) return
      tip = tipFromCentre({ x: pin.at.x + q.x - p.x, y: pin.at.y + q.y - p.y }, c.viewport.zoom)
      c.dragPin(pin.id, tip)
    },
    up(q) {
      if (!tip) return c.openPin(pin.id)
      c.movePin(pin.id, droppedAnchor(old, commentTarget(c, q), { x: tip.x, y: tip.y }))
    },
    cancel() { c.dragPin(pin.id, null) }
  }
}

const select: ToolDef["down"] = (c, p, ev) => {
  const onPin = c.pinAt(p) // pins sit above everything, the "+" dots and handles included
  if (onPin) return pinPress(c, onPin, p)
  const handle = c.grabAt(p) // a "+" dot or a connector's handle: it wins over the body and the items below
  if (handle) return startGrab(c, handle, p)
  const one = c.resizeBox() // the one selected element that can be resized (not a connector or a pencil stroke)
  const grab = one && handleAt(one, p, c.viewport.zoom)
  if (one && grab) {
    const [id] = [...c.selection]
    const base = c.board
    const only = new Set([id!])
    return {
      move(q) {
        const snapped = snapResized(c.snapEnv, resize(one, grab, q), draggedHandle(one, grab, q), q, only)
        c.guides = snapped.guides
        c.setDraft(resizeElement(base, id!, resize(one, grab, snapped.to)))
      },
      up() { c.clearGuides(); c.commitDraft() }
    }
  }
  const id = c.hit(p) ?? c.tabAt(p) // a frame's title pill selects the frame
  if (!id) {
    if (!ev.shiftKey) c.select([]) // a press on empty space deselects at once; the drag then draws a marquee
    return marquee(c, p, ev.shiftKey ? c.selection : new Set())
  }
  if (ev.shiftKey) { c.select(c.selection.has(id) ? [...c.selection].filter((x) => x !== id) : [...c.selection, id]); return null }
  const inGroup = c.selection.has(id)
  if (!inGroup) c.select([id])
  if (!c.canEdit) return null
  const base = c.board
  const moving = new Set(c.selection)
  const pinned = base.elements.some((e) => moving.has(e.id) && isLocked(e, base)) // a locked item stays selectable but never drags
  const start = boxOf(base, moving)
  let moved = false
  return {
    move(q) {
      if (pinned) return
      if (!moved && Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom < MOVED) return
      moved = true
      const to = start ? snapMoved(c.snapEnv, start, { x: q.x - p.x, y: q.y - p.y }, moving) : { dx: q.x - p.x, dy: q.y - p.y, guides: [] }
      c.guides = to.guides
      c.setDraft(moveElements(base, moving, to.dx, to.dy))
    },
    up() {
      c.clearGuides()
      if (moved) { c.setDraft(reparent(c.shown, moving)); c.commitDraft() } else if (inGroup) c.select([id])
    }
  }
}

export const panSession = (c: BoardController, from: Point): Session => {
  let last = from
  return { move(_, screen) { c.panBy(screen.x - last.x, screen.y - last.y); last = screen }, up() {} }
}

const hand: ToolDef["down"] = (c, _p, ev) => panSession(c, ev.screen)

/** A shape tool: a click drops the default size centred there, a drag draws the box. */
const shape = (type: ElementType): ToolDef["down"] => (c, p) => {
  if (!c.canEdit) return null
  const id = c.newId()
  const ghost = (r: ReturnType<typeof rectOf>) => c.styled(newElement(type, r, id))
  return {
    move(q) { c.setGhost(ghost(rectOf(p, q))) },
    up(q) {
      c.setGhost(null)
      const dragged = Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom >= MOVED * 3
      const r = dragged ? rectOf(p, q) : defaultBox(type, p)
      c.create(c.styled(newElement(type, r.w < 24 || r.h < 24 ? defaultBox(type, p) : r, id)))
    }
  }
}

const creator = (type: ElementType): ToolDef => ({ cursor: "crosshair", makes: type, down: shape(type) })

const arrow: ToolDef["down"] = (c, p) => {
  if (!c.canEdit) return null
  const { end: from } = endAt(c, p)
  const id = c.newId()
  return dragEnd(c, p, { build: (to) => connectorOf(c, id, from, to), keep: (to) => endsApart(c, from, to), dropFrom: from })
}

/** What a click with the comment tool is on: the element or frame under it, else nothing (a pin on the empty canvas). */
export const commentTarget = (c: BoardController, p: Point) => { const id = c.hit(p) ?? c.tabAt(p); return id ? (c.elementAt(id) ?? null) : null }

/** The comment tool: a click on a pin opens it, a click on an element or frame comments on it, a click on empty canvas drops a pin there. Works for people who may only comment. */
const comment: ToolDef["down"] = (c, p) => {
  const onPin = c.pinAt(p)
  if (onPin) return pinPress(c, onPin, p)
  if (!c.canComment) return null
  let dragged = false
  return {
    move(q) { dragged ||= Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom >= MOVED },
    up(q) {
      c.setHoverFrame(null)
      if (dragged) return // a drag is not a click; Esc (cancel) just ends the press
      c.commentOn(commentTarget(c, q), q)
      c.setTool("select") // one comment per pick, like the creation tools
    },
    cancel() { c.setHoverFrame(null) }
  }
}

const freehand: ToolDef["down"] = (c, p) => {
  if (!c.canEdit) return null
  const pts = [p]
  const id = c.newId()
  return {
    move(q) { pts.push(q); const s = strokeOf(pts, id, 1.5 / c.viewport.zoom); if (s) c.setGhost(c.styled(s)) },
    up() { c.setGhost(null); const s = strokeOf(pts, id, 2 / c.viewport.zoom); if (s) c.create(c.styled(s)) }
  }
}

export const TOOLS: Readonly<Record<Tool, ToolDef>> = {
  select: { cursor: "default", down: select },
  hand: { cursor: "grab", down: hand },
  note: creator("note"),
  text: creator("text"),
  rect: creator("rect"),
  ellipse: creator("ellipse"),
  diamond: creator("diamond"),
  shape: creator("rect"),
  frame: creator("frame"),
  arrow: { cursor: "crosshair", down: arrow },
  freehand: { cursor: "crosshair", down: freehand },
  comment: { cursor: "crosshair", down: comment }
}

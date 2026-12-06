// One entry per tool, in a table (no chain on the tool name): what a pointer press does under it. A press starts a
// `Session` that follows the pointer until it is released. Tools only talk to the controller.
import type { BoardElement, ElementType, Point } from "@zorel/board-core"
import { type BoardController, type Tool } from "./controller"
import { defaultBox, moveElements, newElement, rectOf, reparent, resizeElement, strokeOf } from "./edit-ops"
import { handleAt, resize } from "./handles"

/** `p` is the pointer in board coordinates, `screen` in host pixels (panning works in those). */
export interface Session { move(p: Point, screen: Point): void; up(p: Point, screen: Point): void }
export interface ToolDef { cursor: string; down(c: BoardController, p: Point, ev: { shiftKey: boolean; screen: Point }): Session | null }

const MOVED = 3 // screen pixels before a press becomes a drag

const marquee = (c: BoardController, p: Point, keep: ReadonlySet<string>): Session => ({
  move(q) { const r = rectOf(p, q); c.setMarquee(r); c.select([...keep, ...c.marqueeIds(r)]) },
  up() { c.setMarquee(null) }
})

const select: ToolDef["down"] = (c, p, ev) => {
  const one = c.selection.size === 1 && c.canEdit ? c.boxOfSelection() : null
  const grab = one && handleAt(one, p, c.viewport.zoom)
  if (one && grab) {
    const [id] = [...c.selection]
    const base = c.board
    const el = base.elements.find((e) => e.id === id)
    if (el && el.type !== "arrow" && el.type !== "freehand") return { move: (q) => c.setDraft(resizeElement(base, id!, resize(one, grab, q))), up: () => c.commitDraft() }
  }
  const id = c.hit(p)
  if (!id) return marquee(c, p, ev.shiftKey ? c.selection : new Set())
  if (ev.shiftKey) { c.select(c.selection.has(id) ? [...c.selection].filter((x) => x !== id) : [...c.selection, id]); return null }
  const inGroup = c.selection.has(id)
  if (!inGroup) c.select([id])
  if (!c.canEdit) return null
  const base = c.board
  const moving = new Set(c.selection)
  let moved = false
  return {
    move(q) {
      if (!moved && Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom < MOVED) return
      moved = true
      c.setDraft(moveElements(base, moving, q.x - p.x, q.y - p.y))
    },
    up() {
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
  const ghost = (r: ReturnType<typeof rectOf>) => newElement(type, r, id)
  return {
    move(q) { c.setGhost(ghost(rectOf(p, q))) },
    up(q) {
      c.setGhost(null)
      const dragged = Math.hypot(q.x - p.x, q.y - p.y) * c.viewport.zoom >= MOVED * 3
      const r = dragged ? rectOf(p, q) : defaultBox(type, p)
      c.create(newElement(type, r.w < 24 || r.h < 24 ? defaultBox(type, p) : r, id))
    }
  }
}

const arrow: ToolDef["down"] = (c, p) => {
  if (!c.canEdit) return null
  const shapeAt = (q: Point) => { const id = c.hit(q); return id && c.elementAt(id)?.type !== "arrow" ? id : null }
  const end = (q: Point) => { const id = shapeAt(q); return id ? { shape: id, side: "auto" as const } : q }
  const from = end(p)
  const id = c.newId()
  const make = (to: BoardElement["to"]): BoardElement => ({ ...newElement("arrow", { x: 0, y: 0, w: 0, h: 0 }, id), from, to })
  return {
    move(q) { c.setGhost(make(end(q))) },
    up(q) {
      c.setGhost(null)
      const to = end(q)
      const same = "shape" in from && "shape" in to && from.shape === to.shape
      const short = !("shape" in from) && !("shape" in to) && Math.hypot(to.x - from.x, to.y - from.y) * c.viewport.zoom < 12
      if (!same && !short) c.create(make(to))
    }
  }
}

const freehand: ToolDef["down"] = (c, p) => {
  if (!c.canEdit) return null
  const pts = [p]
  const id = c.newId()
  return {
    move(q) { pts.push(q); const s = strokeOf(pts, id, 1.5 / c.viewport.zoom); if (s) c.setGhost(s) },
    up() { c.setGhost(null); const s = strokeOf(pts, id, 2 / c.viewport.zoom); if (s) c.create(s) }
  }
}

export const TOOLS: Readonly<Record<Tool, ToolDef>> = {
  select: { cursor: "default", down: select },
  hand: { cursor: "grab", down: hand },
  note: { cursor: "crosshair", down: shape("note") },
  text: { cursor: "text", down: shape("text") },
  rect: { cursor: "crosshair", down: shape("rect") },
  ellipse: { cursor: "crosshair", down: shape("ellipse") },
  diamond: { cursor: "crosshair", down: shape("diamond") },
  frame: { cursor: "crosshair", down: shape("frame") },
  arrow: { cursor: "crosshair", down: arrow },
  freehand: { cursor: "crosshair", down: freehand }
}

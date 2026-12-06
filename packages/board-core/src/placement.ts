import { byId, GAP, union } from "./geometry.ts"
import { SpatialIndex } from "./spatial-index.ts"
import type { Board, BoardElement, Point, Rect } from "./types.ts"

export interface Placed { x: number; y: number; frameId: string | null; growFrame?: { id: string; h: number } }
export type Where = { place: "near" | "inside" | "below"; target: BoardElement }

const HEADER = 48

/** Frames and arrows may be crossed; everything else is an obstacle. */
const blocked = (idx: SpatialIndex, shapes: Map<string, BoardElement>, r: Rect): boolean =>
  idx.query(r).some((id) => { const t = shapes.get(id)!.type; return t !== "frame" && t !== "arrow" })

/** A spot for something of `size` that overlaps no element: beside, below or inside a target, or under everything. */
export const place = (board: Board, size: { w: number; h: number }, where: Where | undefined): Placed => {
  const idx = new SpatialIndex(board)
  const shapes = byId(board)
  const free = (p: Point): boolean => !blocked(idx, shapes, { ...p, ...size })
  const down = (p: Point, limit = 60): Point => {
    let q = p
    for (let i = 0; i < limit && !free(q); i++) q = { x: q.x, y: q.y + size.h + GAP }
    return q
  }

  if (!where) {
    const all = union(board.elements.filter((e) => e.type !== "arrow" && e.type !== "frame").map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })))
    const p = all ? { x: all.x, y: all.y + all.h + GAP } : { x: 0, y: 0 }
    return { ...p, frameId: null }
  }
  const t = where.target
  if (where.place === "below") return { ...down({ x: t.x, y: t.y + t.h + GAP }), frameId: t.frameId }
  if (where.place === "near") {
    const spots: Point[] = [
      { x: t.x + t.w + GAP, y: t.y }, { x: t.x, y: t.y + t.h + GAP },
      { x: t.x - size.w - GAP, y: t.y }, { x: t.x, y: t.y - size.h - GAP }
    ]
    const hit = spots.find(free)
    return { ...(hit ?? down(spots[1]!)), frameId: t.frameId }
  }
  // inside a frame: first free slot of a grid, else a new row at the bottom and the frame grows to hold it
  const stepX = size.w + GAP, stepY = size.h + GAP
  const cols = Math.max(1, Math.floor((t.w - GAP) / stepX))
  for (let row = 0; t.y + HEADER + row * stepY + size.h + GAP <= t.y + t.h; row++) {
    for (let col = 0; col < cols; col++) {
      const p = { x: t.x + GAP + col * stepX, y: t.y + HEADER + row * stepY }
      if (free(p)) return { ...p, frameId: t.id }
    }
  }
  const kids = board.elements.filter((e) => e.frameId === t.id)
  const bottom = Math.max(t.y + HEADER - GAP, ...kids.map((k) => k.y + k.h))
  const p = down({ x: t.x + GAP, y: bottom + GAP })
  return { ...p, frameId: t.id, growFrame: { id: t.id, h: Math.max(t.h, p.y + size.h + GAP - t.y) } }
}

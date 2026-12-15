import RBush from "rbush"
import { shapeKindOf } from "./defaults.ts"
import { boundsOf, byId, distToSegment, route } from "./geometry.ts"
import { SHAPES } from "./shapes.ts"
import type { Board, BoardElement, Point, Rect } from "./types.ts"

interface Item { minX: number; minY: number; maxX: number; maxY: number; id: string; z: number }

const toItem = (r: Rect, id: string, z: number): Item => ({ minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h, id, z })

/** Spatial index over a board: hit test, viewport culling, marquee. Rebuild after a change (bulk load is fast). */
export class SpatialIndex {
  private readonly tree = new RBush<Item>()
  private readonly shapes: Map<string, BoardElement>
  private readonly zOf = new Map<string, number>()

  constructor(board: Board) {
    this.shapes = byId(board)
    const items: Item[] = []
    board.elements.forEach((el, z) => {
      this.zOf.set(el.id, z)
      const b = boundsOf(el, this.shapes)
      if (b) items.push(toItem(b, el.id, z))
    })
    this.tree.load(items)
  }

  /** Ids whose box meets the rectangle (culling), in ascending z order. */
  query(r: Rect): string[] {
    return this.tree.search({ minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }).sort((a, b) => a.z - b.z).map((i) => i.id)
  }

  /** Marquee: elements fully inside, or touching with `mode: "touch"`. */
  marquee(r: Rect, mode: "inside" | "touch" = "inside"): string[] {
    const hits = this.query(r)
    if (mode === "touch") return hits
    return hits.filter((id) => {
      const b = boundsOf(this.shapes.get(id)!, this.shapes)!
      return b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h
    })
  }

  /** The topmost element under a point; `tolerance` widens thin things (arrows, lines); `accept` skips elements (a connector end looks for anchorable ones only). Frames only answer on their title strip and border. */
  hit(p: Point, tolerance = 4, accept?: (el: BoardElement) => boolean): string | null {
    const found = this.tree.search({ minX: p.x - tolerance, minY: p.y - tolerance, maxX: p.x + tolerance, maxY: p.y + tolerance })
    found.sort((a, b) => b.z - a.z)
    for (const item of found) { const el = this.shapes.get(item.id)!; if ((!accept || accept(el)) && this.precise(el, p, tolerance)) return item.id }
    return null
  }

  private precise(el: BoardElement, p: Point, tol: number): boolean {
    if (el.type === "arrow") {
      const pts = route(el, this.shapes)
      return !!pts && pts.slice(1).some((b, i) => distToSegment(p, pts[i]!, b) <= tol)
    }
    const cx = el.x + el.w / 2, cy = el.y + el.h / 2
    const kind = shapeKindOf(el)
    if (kind === "ellipse") {
      const a = el.w / 2 + tol, b = el.h / 2 + tol
      return ((p.x - cx) / a) ** 2 + ((p.y - cy) / b) ** 2 <= 1
    }
    if (kind === "diamond") return Math.abs(p.x - cx) / (el.w / 2 + tol) + Math.abs(p.y - cy) / (el.h / 2 + tol) <= 1
    if (kind && kind !== "rect") return SHAPES[kind].contains(p.x - el.x, p.y - el.y, el.w, el.h)
    if (el.type === "frame") {
      const inner = p.x > el.x + tol && p.x < el.x + el.w - tol && p.y > el.y + 32 && p.y < el.y + el.h - tol
      return !inner
    }
    return true
  }
}

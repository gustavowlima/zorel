// Stacking order (spec 5.8): `forward` / `backward` move a selection one step among the elements it overlaps; pure, over ids.
import { boundsOf, byId, overlaps } from "./geometry.ts"
import type { Board } from "./types.ts"

export type StackMove = "front" | "back" | "forward" | "backward"

/** The ids in the new ascending z order after moving `ids`. Unknown ids are ignored. */
export const restackOrder = (board: Board, ids: ReadonlySet<string>, where: StackMove): string[] => {
  const all = board.elements.map((e) => e.id)
  const moved = all.filter((id) => ids.has(id))
  const rest = all.filter((id) => !ids.has(id))
  if (where === "front") return [...rest, ...moved]
  if (where === "back") return [...moved, ...rest]
  const shapes = byId(board)
  const box = (id: string) => boundsOf(shapes.get(id)!, shapes)
  const hits = (a: string, b: string): boolean => { const p = box(a), q = box(b); return !!p && !!q && overlaps(p, q) }
  const order = [...all]
  const up = where === "forward"
  for (const id of up ? [...moved].reverse() : moved) {
    const at = order.indexOf(id)
    const span = up ? order.slice(at + 1) : order.slice(0, at).reverse()
    const hop = span.find((o) => !ids.has(o) && hits(id, o))
    if (hop === undefined) continue
    order.splice(at, 1)
    const to = order.indexOf(hop)
    order.splice(up ? to + 1 : to, 0, id)
  }
  return order
}

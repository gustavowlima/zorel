// Merging of parallel entries (spec 4.5): a pure render + route rule, nothing is stored. Connectors that end on the same side of the
// same shape share their last stub, and a group whose heads look alike draws one head.
import { byId } from "./geometry.ts"
import { resolveEnds, type RouteResult, routeArrow } from "./route.ts"
import type { Board, BoardElement } from "./types.ts"

const groupKey = (shape: string, side: string): string => `${shape}:${side}`
const widthOf = (a: BoardElement): string => a.style.strokeWidth ?? "regular"
const headKey = (a: BoardElement, end: "start" | "end", target: string): string =>
  `${target}|${end === "end" ? (a.endHead ?? "open") : (a.startHead ?? "none")}|${a.style.color}|${widthOf(a)}`

export interface BoardRoutes {
  routes: Map<string, RouteResult>
  /** Arrow ids that draw their end / start head; a merged group draws it once (its topmost member). */
  heads: { start: Set<string>; end: Set<string> }
}

/** Routes every arrow of the board with merging applied. O(arrows). */
export const routeBoard = (board: Board, shapes: ReadonlyMap<string, BoardElement> = byId(board)): BoardRoutes => {
  const arrows = board.elements.filter((e) => e.type === "arrow")
  const ends = new Map(arrows.map((a) => [a.id, resolveEnds(a, shapes)] as const))
  const count = (key: (a: BoardElement) => string | null): Map<string, number> => {
    const m = new Map<string, number>()
    for (const a of arrows) { const k = key(a); if (k) m.set(k, (m.get(k) ?? 0) + 1) }
    return m
  }
  const toKey = (a: BoardElement): string | null => { const e = ends.get(a.id); return e?.[1].side && a.to && "shape" in a.to ? groupKey(a.to.shape, e[1].side) : null }
  const fromKey = (a: BoardElement): string | null => {
    const e = ends.get(a.id)
    return e?.[0].side && a.from && "shape" in a.from && (a.startHead ?? "none") !== "none" ? groupKey(a.from.shape, e[0].side) : null
  }
  const [tos, froms] = [count(toKey), count(fromKey)]
  const routes = new Map<string, RouteResult>()
  const heads = { start: new Set<string>(), end: new Set<string>() }
  const owner = { start: new Map<string, string>(), end: new Map<string, string>() }
  for (const a of arrows) {
    const [tk, fk] = [toKey(a), fromKey(a)]
    const r = routeArrow(a, shapes, { mergeEnd: !!tk && tos.get(tk)! > 1, mergeStart: !!fk && froms.get(fk)! > 1 })
    if (!r) continue
    routes.set(a.id, r)
    // Later arrows are higher in z: the last one of a look-alike group owns the head.
    for (const [end, k] of [["end", tk], ["start", fk]] as const) {
      if (end === "end" ? (a.endHead ?? "open") === "none" : (a.startHead ?? "none") === "none") continue
      const merged = !!k && (end === "end" ? tos : froms).get(k)! > 1
      owner[end].set(merged ? headKey(a, end, k!) : a.id, a.id)
    }
  }
  for (const end of ["start", "end"] as const) for (const id of owner[end].values()) heads[end].add(id)
  return { routes, heads }
}

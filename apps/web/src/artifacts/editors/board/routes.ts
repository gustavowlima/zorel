// Connector routes for what is on screen, incremental: `createRouteCache` re-routes only the connectors whose ends moved,
// and merging (spec 4.5) is decided over the arrows handed in (the visible ones: every arrow ending on a visible shape's
// side is visible too, so the counts are right). Same rule as board-core `routeBoard`, which re-routes the whole board on
// every call (about 10 us per connector: 15 ms at 1,500), too slow for a drag frame.
// ponytail: mirrors merge.ts; the clean fix is a cache option on `routeBoard` in board-core.
import { type BoardElement, createRouteCache, resolveEnds, type RouteResult, routeArrow } from "@zorel/board-core"

export interface BoardRoutes {
  routes: Map<string, RouteResult>
  /** Arrow ids that draw their start / end head; a merged group of look-alike heads draws one (its topmost member). */
  heads: { start: Set<string>; end: Set<string> }
}

type Shapes = ReadonlyMap<string, BoardElement>
const widthOf = (a: BoardElement): string => a.style.strokeWidth ?? "regular"
const headOf = (a: BoardElement, end: "start" | "end"): string => (end === "end" ? (a.endHead ?? "open") : (a.startHead ?? "none"))

export const createRouter = () => {
  const cache = createRouteCache()
  const seen = new Set<string>()
  return {
    /** Routes `arrows` (in z order) against `shapes`. */
    route(arrows: readonly BoardElement[], shapes: Shapes): BoardRoutes {
      const ends = new Map(arrows.map((a) => [a.id, resolveEnds(a, shapes)] as const))
      const sideKey = (a: BoardElement, end: "start" | "end"): string | null => {
        const e = ends.get(a.id)
        const [glue, side] = end === "end" ? [a.to, e?.[1].side] : [a.from, e?.[0].side]
        if (!side || !glue || !("shape" in glue)) return null
        return end === "start" && headOf(a, "start") === "none" ? null : `${glue.shape}:${side}`
      }
      const count = (end: "start" | "end"): Map<string, number> => {
        const m = new Map<string, number>()
        for (const a of arrows) { const k = sideKey(a, end); if (k) m.set(k, (m.get(k) ?? 0) + 1) }
        return m
      }
      const tos = count("end"), froms = count("start")
      const out: BoardRoutes = { routes: new Map(), heads: { start: new Set(), end: new Set() } }
      const owner = { start: new Map<string, string>(), end: new Map<string, string>() }
      for (const a of arrows) {
        const keys = { end: sideKey(a, "end"), start: sideKey(a, "start") }
        const merged = { end: !!keys.end && tos.get(keys.end)! > 1, start: !!keys.start && froms.get(keys.start)! > 1 }
        const r = cache.get(a, shapes, { mergeEnd: merged.end, mergeStart: merged.start })
        seen.add(a.id)
        if (!r) continue
        out.routes.set(a.id, r)
        for (const end of ["end", "start"] as const) {
          if (headOf(a, end) === "none") continue
          owner[end].set(merged[end] ? `${keys[end]}|${headOf(a, end)}|${a.style.color}|${widthOf(a)}` : a.id, a.id)
        }
      }
      for (const end of ["start", "end"] as const) for (const id of owner[end].values()) out.heads[end].add(id)
      return out
    },
    /** One connector alone (a ghost being drawn): no merging, always draws its heads. */
    one(arrow: BoardElement, shapes: Shapes): BoardRoutes {
      const r = routeArrow(arrow, shapes)
      return { routes: new Map(r ? [[arrow.id, r]] : []), heads: { start: new Set([arrow.id]), end: new Set([arrow.id]) } }
    },
    /** Forgets connectors that are no longer on the board. */
    retain(live: ReadonlySet<string>): void {
      for (const id of seen) if (!live.has(id)) { cache.drop(id); seen.delete(id) }
    }
  }
}
export type Router = ReturnType<typeof createRouter>

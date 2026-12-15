import { GAP, union } from "./geometry.ts"
import type { BoardElement, Point } from "./types.ts"

export type Layout = "grid" | "tree" | "flow" | "columns"

/** Depth of each element along the edges (longest path from a root); an edge that closes a cycle is ignored. */
const depths = (ids: string[], edges: ReadonlyArray<readonly [string, string]>): Map<string, number> => {
  const parents = new Map(ids.map((i) => [i, [] as string[]]))
  for (const [a, b] of edges) if (parents.has(a) && parents.has(b) && a !== b) parents.get(b)!.push(a)
  const memo = new Map<string, number>()
  const walk = (id: string, stack: Set<string>): number => {
    const known = memo.get(id)
    if (known !== undefined) return known
    stack.add(id)
    let d = 0
    for (const p of parents.get(id)!) if (!stack.has(p)) d = Math.max(d, walk(p, stack) + 1)
    stack.delete(id)
    memo.set(id, d)
    return d
  }
  for (const id of ids) walk(id, new Set())
  return memo
}

/** New top-left of each element, arranged from the top-left of the set's box. Pure; the caller moves the elements. */
export const arrange = (els: ReadonlyArray<BoardElement>, edges: ReadonlyArray<readonly [string, string]>, layout: Layout): Map<string, Point> => {
  const out = new Map<string, Point>()
  const box = union(els)
  if (!box || els.length === 0) return out
  const cw = Math.max(...els.map((e) => e.w)) + GAP, ch = Math.max(...els.map((e) => e.h)) + GAP
  const n = els.length
  const side = Math.ceil(Math.sqrt(n))

  if (layout === "grid") for (const [i, e] of els.entries()) out.set(e.id, { x: box.x + (i % side) * cw, y: box.y + Math.floor(i / side) * ch })
  else if (layout === "columns") for (const [i, e] of els.entries()) out.set(e.id, { x: box.x + Math.floor(i / side) * cw, y: box.y + (i % side) * ch })
  else {
    const depth = depths(els.map((e) => e.id), edges)
    const layers = new Map<number, BoardElement[]>()
    for (const e of els) { const d = depth.get(e.id)!; layers.set(d, [...(layers.get(d) ?? []), e]) }
    const widest = Math.max(...[...layers.values()].map((l) => l.length))
    for (const [d, list] of layers) {
      list.forEach((e, i) => {
        if (layout === "flow") out.set(e.id, { x: box.x + d * cw, y: box.y + i * ch })
        else out.set(e.id, { x: box.x + (i + (widest - list.length) / 2) * cw, y: box.y + d * ch })
      })
    }
  }
  return out
}

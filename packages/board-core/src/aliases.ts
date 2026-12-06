import type { Board, BoardElement } from "./types.ts"

const PREFIX: Readonly<Record<BoardElement["type"], string>> = {
  note: "n", text: "t", rect: "s", ellipse: "s", diamond: "s", arrow: "a", freehand: "d", frame: "f", image: "i"
}

export interface AliasMap { toId: Map<string, string>; toAlias: Map<string, string>; counts: Map<string, number> }

/**
 * Short names for agents (`n1`, `f2`, ...): a counter per prefix in z order. Stable while elements are only added;
 * ponytail: deleting shifts later aliases of that prefix, so every batch resolves against the map taken at its start.
 */
export const aliasesOf = (board: Board): AliasMap => {
  const map: AliasMap = { toId: new Map(), toAlias: new Map(), counts: new Map() }
  for (const el of board.elements) assignAlias(map, el)
  return map
}

export const assignAlias = (map: AliasMap, el: BoardElement): string => {
  const p = PREFIX[el.type]
  const n = (map.counts.get(p) ?? 0) + 1
  map.counts.set(p, n)
  const alias = `${p}${n}`
  map.toId.set(alias, el.id)
  map.toAlias.set(el.id, alias)
  return alias
}

// The board in Yjs (spec 044 Appendix A): `elements` is a Y.Map<id, Y.Map> with one field per property plus `z`, a
// fractional index string; `meta` holds the background. The scene itself is this package's `Board`; this file only moves it
// in and out of a doc. The server adapter and the web editor both go through here (subpath `@zorel/board-core/yjs`).
import * as Y from "yjs"
import { diffBoards } from "./commands.ts"
import { parseBoard } from "./json.ts"
import type { Board } from "./types.ts"

export const ELEMENTS = "elements"
export const META = "meta"
const KEYS = ["type", "x", "y", "w", "h", "rotation", "frameId", "style", "text", "from", "to", "points", "artifactId"] as const

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const digit = (s: string, i: number): number => (i < s.length ? DIGITS.indexOf(s[i]!) : 0)

/** A string strictly between `lo` and `hi` (null: no bound). Concurrent inserts into one gap both fit; ties break by id. ponytail: appends grow the key one char per ~30 inserts. */
export const between = (lo: string | null, hi: string | null): string => {
  const a = lo ?? ""
  let out = ""
  let tight = hi !== null
  for (let i = 0; ; i++) {
    const x = digit(a, i)
    const y = tight ? digit(hi!, i) : DIGITS.length
    if (y - x > 1) return out + DIGITS[tight ? x + ((y - x) >> 1) : x + 1]
    out += DIGITS[x]
    if (y > x) tight = false
  }
}

export const elementsOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(ELEMENTS)
export const metaOf = (doc: Y.Doc) => doc.getMap(META)

export const readBoard = (doc: Y.Doc): Board => {
  const entries = [...elementsOf(doc)].map(([id, m]) => ({ id, z: String(m.get("z") ?? ""), raw: { ...m.toJSON(), id } }))
  entries.sort((p, q) => (p.z < q.z ? -1 : p.z > q.z ? 1 : p.id < q.id ? -1 : 1))
  return parseBoard({ format: "zorel-board", version: 1, background: metaOf(doc).get("background"), elements: entries.map((e) => e.raw) }).board
}

/** Writes what differs between `before` (what the doc holds) and `after`, as one transaction. New elements get a z after their predecessor. */
export const writeBoard = (doc: Y.Doc, before: Board, after: Board, origin?: unknown): void => {
  const els = elementsOf(doc)
  const zs = new Map<string, string>([...els].map(([id, m]) => [id, String(m.get("z") ?? "")]))
  const old = new Map(before.elements.map((e) => [e.id, e]))
  const added = new Set(diffBoards("", before, after).changes.filter((c) => !c.before).map((c) => c.id))
  doc.transact(() => {
    if (before.background !== after.background) metaOf(doc).set("background", after.background)
    const alive = new Set(after.elements.map((e) => e.id))
    for (const id of els.keys()) if (!alive.has(id)) els.delete(id)
    after.elements.forEach((el, i) => {
      if (added.has(el.id)) {
        const next = after.elements.slice(i + 1).find((e) => !added.has(e.id))
        const z = between(zs.get(after.elements[i - 1]?.id ?? "") ?? null, next ? (zs.get(next.id) ?? null) : null)
        zs.set(el.id, z)
        const m = new Y.Map<unknown>()
        els.set(el.id, m)
        m.set("z", z)
        for (const k of KEYS) if (el[k] !== undefined) m.set(k, el[k])
        return
      }
      const m = els.get(el.id)
      const prev = old.get(el.id)
      if (!m || !prev) return
      for (const k of KEYS) {
        if (JSON.stringify(prev[k]) === JSON.stringify(el[k])) continue
        if (el[k] === undefined) m.delete(k)
        else m.set(k, el[k])
      }
    })
  }, origin)
}

/** Moves elements to the front or the back of the stack (a new fractional index; the others keep theirs). */
export const restack = (doc: Y.Doc, ids: readonly string[], where: "front" | "back", origin?: unknown): void => {
  const els = elementsOf(doc)
  const zs = [...els.values()].map((m) => String(m.get("z") ?? "")).sort()
  doc.transact(() => {
    let edge = where === "front" ? (zs.at(-1) ?? null) : (zs[0] ?? null)
    for (const id of ids) {
      const z = where === "front" ? between(edge, null) : between(null, edge)
      els.get(id)?.set("z", z)
      edge = z
    }
  }, origin)
}

/** A number that only grows with every change made to the doc: the "version" an agent names when it writes. */
export const docVersion = (doc: Y.Doc): number => [...Y.decodeStateVector(Y.encodeStateVector(doc)).values()].reduce((a, b) => a + b, 0)

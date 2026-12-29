// The board in Yjs (spec 044 Appendix A): `elements` is a Y.Map<id, Y.Map> with one field per property plus `z`, a
// fractional index string; `meta` holds the background. The scene itself is this package's `Board`; this file only moves it
// in and out of a doc. The server adapter and the web editor both go through here (subpath `@zorel/board-core/yjs`).
import * as Y from "yjs"
import { diffBoards } from "./commands"
import { extrasOut, styleOut } from "./fields"
import { parseBoard } from "./json"
import { restackOrder, type StackMove } from "./order"
import type { Board, BoardElement } from "./types"

export const ELEMENTS = "elements"
export const META = "meta"
const KEYS = ["type", "x", "y", "w", "h", "rotation", "frameId", "text", "from", "to", "points", "artifactId", "ref"] as const
/** Style fields live under one key each (`s.color`, `s.strokeWidth`, ...) so two people changing different fields both win. */
export const STYLE_PREFIX = "s."
const LEGACY_STYLE = "style"
const LEGACY_BOLD = `${STYLE_PREFIX}bold`
const WEIGHT = `${STYLE_PREFIX}weight`

/** Every Y.Map key an element writes, with its value: core fields, per-field style, extras. */
export const flatFields = (el: BoardElement): Record<string, unknown> => {
  const o: Record<string, unknown> = {}
  for (const k of KEYS) if (el[k] !== undefined) o[k] = el[k]
  for (const [k, v] of Object.entries(styleOut(el))) o[STYLE_PREFIX + k] = v
  return Object.assign(o, extrasOut(el))
}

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

/** The element as the json reader expects it: per-field style keys folded into `style` over the legacy `style` object, if any. */
const rawOf = (id: string, m: Y.Map<unknown>): Record<string, unknown> => {
  const json = m.toJSON() as Record<string, unknown>
  const style: Record<string, unknown> = { ...((json[LEGACY_STYLE] as Record<string, unknown> | undefined) ?? {}) }
  const raw: Record<string, unknown> = { id }
  for (const [k, v] of Object.entries(json)) {
    if (k.startsWith(STYLE_PREFIX)) style[k.slice(STYLE_PREFIX.length)] = v
    else if (k !== LEGACY_STYLE) raw[k] = v
  }
  raw.style = style
  return raw
}

export const readBoard = (doc: Y.Doc): Board => {
  const entries = [...elementsOf(doc)].map(([id, m]) => ({ id, z: String(m.get("z") ?? ""), raw: rawOf(id, m) }))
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
        for (const [k, v] of Object.entries(flatFields(el))) m.set(k, v)
        return
      }
      const m = els.get(el.id)
      const prev = old.get(el.id)
      if (!m || !prev) return
      const [was, now] = [flatFields(prev), flatFields(el)]
      const same = (k: string) => JSON.stringify(was[k]) === JSON.stringify(now[k])
      const keys = new Set([...Object.keys(was), ...Object.keys(now)])
      const changed = [...keys].filter((k) => !same(k))
      if (!changed.length) return
      // First change of an element that still has the legacy `style` object: write every field, then drop the object.
      const legacy = m.has(LEGACY_STYLE)
      if (legacy) { m.delete(LEGACY_STYLE); for (const k of keys) if (k.startsWith(STYLE_PREFIX)) m.set(k, now[k]) }
      // v1 wrote `s.bold`; the reader folds it into weight, so drop it once the element is rewritten (weight carries it on).
      const oldBold = m.has(LEGACY_BOLD)
      if (oldBold) { m.delete(LEGACY_BOLD); if (now[WEIGHT] !== undefined) m.set(WEIGHT, now[WEIGHT]) }
      for (const k of changed) {
        if (legacy && k.startsWith(STYLE_PREFIX) && k in now) continue
        if (now[k] === undefined) m.delete(k)
        else m.set(k, now[k])
      }
    })
  }, origin)
}

/** Moves elements in the stack (a new fractional index for the moved ones; the others keep theirs). */
export const restack = (doc: Y.Doc, ids: readonly string[], where: StackMove, origin?: unknown): void => {
  const els = elementsOf(doc)
  const zs = [...els.values()].map((m) => String(m.get("z") ?? "")).sort()
  doc.transact(() => {
    if (where === "front" || where === "back") {
      let edge = where === "front" ? (zs.at(-1) ?? null) : (zs[0] ?? null)
      for (const id of ids) {
        const z = where === "front" ? between(edge, null) : between(null, edge)
        els.get(id)?.set("z", z)
        edge = z
      }
      return
    }
    const chosen = new Set(ids)
    const order = restackOrder(readBoard(doc), chosen, where)
    const z = new Map(order.map((id) => [id, String(els.get(id)?.get("z") ?? "")]))
    order.forEach((id, i) => {
      if (!chosen.has(id)) return
      const after = order.slice(i + 1).find((o) => !chosen.has(o))
      const fresh = between(i > 0 ? z.get(order[i - 1]!)! : null, after ? z.get(after)! : null)
      z.set(id, fresh)
      els.get(id)?.set("z", fresh)
    })
  }, origin)
}

/** A number that only grows with every change made to the doc: the "version" an agent names when it writes. What was deleted counts too: Yjs's clocks move only for what is written. */
export const docVersion = (doc: Y.Doc): number => {
  const written = [...Y.decodeStateVector(Y.encodeStateVector(doc)).values()].reduce((a, b) => a + b, 0)
  const deleted = [...Y.createDeleteSetFromStructStore(doc.store).clients.values()].flat().reduce((n, range) => n + range.len, 0)
  return written + deleted
}

// The table in a Y.Doc (spec 044 data tables). `fields` and `views` are Y.Arrays of Y.Maps (one key per property; lists such
// as options or a view's filter are plain values replaced whole). `records` is a Y.Map by record id of Y.Maps with `createdAt`,
// `createdBy` and one `c:<fieldId>` key per cell, plus `recordOrder`, a Y.Array of ids. A cell is a plain value, so two people
// editing different cells of one record never conflict (one cell is last-writer-wins). The server adapter and the web editor
// both go through this file (subpath `@zorel/table-core/yjs`).
import * as Y from "yjs"
import { fromRaw } from "./json.ts"
import type { Table, Value } from "./types.ts"

export const CELL_PREFIX = "c:"
export const fieldsOf = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("fields")
export const viewsOf = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("views")
export const recordsOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("records")
export const orderOf = (doc: Y.Doc) => doc.getArray<string>("recordOrder")

const unique = <T extends { id: string }>(list: T[]): T[] => {
  const seen = new Set<string>()
  return list.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
}

export const readTable = (doc: Y.Doc): Table => {
  const records = recordsOf(doc)
  const listed = unique(orderOf(doc).toArray().filter((id) => records.has(id)).map((id) => ({ id })))
  const listedIds = new Set(listed.map((x) => x.id))
  // A record that is in the map but not in the order (an order entry lost to a concurrent delete) shows last, by id.
  const strays = [...records.keys()].filter((id) => !listedIds.has(id)).sort().map((id) => ({ id }))
  const recordRaw = ({ id }: { id: string }) => {
    const m = records.get(id)!
    const cells: Record<string, unknown> = {}
    for (const [k, v] of m) if (k.startsWith(CELL_PREFIX)) cells[k.slice(CELL_PREFIX.length)] = v
    return { id, createdAt: m.get("createdAt"), createdBy: m.get("createdBy"), cells }
  }
  const maps = (arr: Y.Array<Y.Map<unknown>>) => unique(arr.toArray().map((m) => m.toJSON() as { id: string }))
  return fromRaw({ fields: maps(fieldsOf(doc)), views: maps(viewsOf(doc)), records: [...listed, ...strays].map(recordRaw) })
}

const sameValue = (a: unknown, b: unknown) => a === b || (typeof a === "object" && JSON.stringify(a) === JSON.stringify(b))

/** Make a Y.Map hold exactly `want` (set what differs, delete what is gone). `keep` leaves keys of other writers' kind alone. */
const syncKeys = (m: Y.Map<unknown>, want: Record<string, unknown>, owns: (key: string) => boolean = () => true) => {
  for (const k of [...m.keys()]) if (owns(k) && !(k in want)) m.delete(k)
  for (const [k, v] of Object.entries(want)) if (!sameValue(m.get(k), v)) m.set(k, v)
}

/** Make an array of Y.Maps list exactly `want`'s ids in order; existing maps are updated in place, never recreated. */
const syncList = <T extends { id: string }>(arr: Y.Array<Y.Map<unknown>>, want: readonly T[], entries: (item: T) => Record<string, unknown>) => {
  const wanted = new Set(want.map((x) => x.id))
  const idAt = (m: Y.Map<unknown>) => String(m.get("id"))
  for (let i = arr.length - 1; i >= 0; i--) if (!wanted.has(idAt(arr.get(i)))) arr.delete(i, 1)
  const ids = arr.toArray().map(idAt)
  for (const [i, item] of want.entries()) {
    if (ids[i] === item.id) {
      syncKeys(arr.get(i), entries(item))
      continue
    }
    const j = ids.indexOf(item.id, i + 1)
    if (j >= 0) { arr.delete(j, 1); ids.splice(j, 1) }
    const m = new Y.Map<unknown>()
    for (const [k, v] of Object.entries(entries(item))) m.set(k, v)
    arr.insert(i, [m])
    ids.splice(i, 0, item.id)
  }
}

const fieldEntries = (f: Table["fields"][number]): Record<string, unknown> => ({
  id: f.id, name: f.name, type: f.type,
  ...(f.options ? { options: f.options } : {}),
  ...(f.width !== undefined ? { width: f.width } : {})
})
const viewEntries = (v: Table["views"][number]): Record<string, unknown> => ({
  id: v.id, name: v.name, filter: v.filter, sort: v.sort, hidden: v.hidden,
  ...(v.order ? { order: v.order } : {}),
  ...(v.widths ? { widths: v.widths } : {})
})
const recordEntries = (r: Table["records"][number]): Record<string, unknown> => {
  const o: Record<string, unknown> = { createdAt: r.createdAt, createdBy: r.createdBy }
  for (const [k, v] of Object.entries(r.cells)) o[CELL_PREFIX + k] = v
  return o
}
const isCellKey = (k: string) => k.startsWith(CELL_PREFIX)

/**
 * Write `next` into the doc as the smallest change, in one transaction (one undo step): only the keys that differ are set.
 * It diffs against what the doc holds now, so call it right after the read it follows (the server adapter and the editor do).
 * `origin` tells observers who wrote.
 */
export function writeTable(doc: Y.Doc, next: Table, origin?: unknown): void {
  doc.transact(() => {
    syncList(fieldsOf(doc), next.fields, fieldEntries)
    syncList(viewsOf(doc), next.views, viewEntries)
    const [records, order] = [recordsOf(doc), orderOf(doc)]
    const wanted = new Set(next.records.map((r) => r.id))
    for (const id of [...records.keys()]) if (!wanted.has(id)) records.delete(id)
    for (const r of next.records) {
      const m = records.get(r.id)
      if (m) syncKeys(m, recordEntries(r), (k) => isCellKey(k) || k === "createdAt" || k === "createdBy")
      else {
        const created = new Y.Map<unknown>()
        for (const [k, v] of Object.entries(recordEntries(r))) created.set(k, v)
        records.set(r.id, created)
      }
    }
    const ids = order.toArray()
    for (let i = ids.length - 1; i >= 0; i--) if (!wanted.has(ids[i]!)) { order.delete(i, 1); ids.splice(i, 1) }
    if (!ids.length) return void order.insert(0, next.records.map((r) => r.id))
    next.records.forEach((r, i) => {
      if (ids[i] === r.id) return
      const j = ids.indexOf(r.id, i + 1)
      if (j >= 0) { order.delete(j, 1); ids.splice(j, 1) }
      order.insert(i, [r.id])
      ids.splice(i, 0, r.id)
    })
  }, origin)
}

/** One cell edit (or several): `null` empties a cell. One transaction, so one undo step. Does nothing for a record that is gone. */
export function writeCells(doc: Y.Doc, edits: ReadonlyArray<readonly [recordId: string, fieldId: string, value: Value | null]>, origin?: unknown): void {
  const records = recordsOf(doc)
  doc.transact(() => {
    for (const [id, field, value] of edits) {
      const m = records.get(id)
      if (!m) continue
      if (value === null) m.delete(CELL_PREFIX + field)
      else if (m.get(CELL_PREFIX + field) !== value) m.set(CELL_PREFIX + field, value)
    }
  }, origin)
}

/** Calls `fn` once per transaction that changed the table, by anyone (`local`: made on this doc); returns the function that stops listening. */
export function observeTable(doc: Y.Doc, fn: (origin: unknown, local: boolean) => void): () => void {
  const on = (tx: Y.Transaction) => { if (tx.changed.size) fn(tx.origin, tx.local) }
  doc.on("afterTransaction", on)
  return () => doc.off("afterTransaction", on)
}

/** A Yjs update that holds exactly this table (what `empty()` returns). */
export function updateOf(table: Table): Uint8Array {
  const doc = new Y.Doc()
  writeTable(doc, table)
  const update = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return update
}

/** A number that grows with every change anyone makes to the doc (the sum of the state vector's clocks). */
export function versionOf(doc: Y.Doc): number {
  let sum = 0
  for (const clock of Y.decodeStateVector(Y.encodeStateVector(doc)).values()) sum += clock
  return sum
}

// The pure side of table comments (spec 044, comments.md): an anchor is a record id (+ a field id for one cell), so it follows a
// sort, a filter, an insert or a delete by itself. Here: the anchor of a selection, which records and cells carry a marker, which
// threads lost their target, and where a thread sits in the rows.
import type { Anchor, Thread } from "@zorel/client"
import type { Field, Table, TableRecord } from "@zorel/table-core"
import { draftOf } from "./draft"
import { cellKey } from "./presence"

export type TableAnchor = Extract<Anchor, { kind: "table" }>
type Placed = Pick<Thread, "id" | "anchor" | "status" | "orphaned">
const MAX_QUOTE = 120

/** The open threads on one record or one cell, oldest first: a marker opens the first. */
export interface Mark { readonly ids: readonly string[] }
export interface Marks {
  /** Record-level threads, by record id. */
  readonly rows: ReadonlyMap<string, Mark>
  /** Cell threads, by `cellKey(record, field)`. */
  readonly cells: ReadonlyMap<string, Mark>
}
export const NO_MARKS: Marks = { rows: new Map(), cells: new Map() }

const tableOnes = (threads: readonly Placed[]) => threads.flatMap((t) => (t.anchor.kind === "table" ? [{ id: t.id, a: t.anchor, t }] : []))

/** Markers for the open threads (a resolved or orphaned one draws none). */
export function marksOf(threads: readonly Placed[]): Marks {
  const rows = new Map<string, string[]>()
  const cells = new Map<string, string[]>()
  for (const { id, a, t } of tableOnes(threads)) {
    if (t.status !== "open" || t.orphaned) continue
    const [into, key] = a.field === undefined ? [rows, a.record] : [cells, cellKey(a.record, a.field)]
    into.set(key, [...(into.get(key) ?? []), id])
  }
  const wrap = (m: Map<string, string[]>) => new Map([...m].map(([k, ids]) => [k, { ids }]))
  return rows.size + cells.size === 0 ? NO_MARKS : { rows: wrap(rows), cells: wrap(cells) }
}

/**
 * The table threads whose record or field is no longer in the table. The whole table counts, not the view: a filtered or hidden
 * record, or a hidden field, is still there. Nothing to check without table threads (a big table is not walked for nothing).
 */
export function goneOf(threads: readonly Placed[], table: Pick<Table, "records" | "fields">): ReadonlySet<string> {
  const mine = tableOnes(threads)
  if (mine.length === 0) return new Set()
  const records = new Set(table.records.map((r) => r.id))
  const fields = new Set(table.fields.map((f) => f.id))
  return new Set(mine.filter(({ a }) => !records.has(a.record) || (a.field !== undefined && !fields.has(a.field))).map((x) => x.id))
}

/** What a person recognises the record by: its first filled field; empty when that is `skip` (the quote names that field itself). */
const titleOf = (fields: readonly Field[], record: TableRecord, skip?: string): string => {
  for (const f of fields) {
    const text = draftOf(f, record.cells[f.id]).trim()
    if (text) return f.id === skip ? "" : text
  }
  return ""
}

/** The anchor of a record (no field) or of one of its cells. The quote is what the person saw: "Title · Field: value". */
export function anchorOf(fields: readonly Field[], record: TableRecord, field?: Field): TableAnchor {
  const title = titleOf(fields, record, field?.id)
  const value = field ? draftOf(field, record.cells[field.id]).trim() : ""
  const quote = field ? `${title ? `${title} · ` : ""}${field.name}${value ? `: ${value}` : ""}` : title
  return { kind: "table", v: 1, record: record.id, ...(field && { field: field.id }), ...(quote && { quote: quote.slice(0, MAX_QUOTE) }) }
}

/** Reading order of a thread: its row index (a cell a little after its record's own comments), undefined when the record is not shown. */
export function rankOf(anchor: Anchor, rows: readonly TableRecord[], fields: readonly Field[]): number | undefined {
  if (anchor.kind !== "table") return undefined
  const r = rows.findIndex((x) => x.id === anchor.record)
  if (r < 0) return undefined
  const c = anchor.field === undefined ? -1 : fields.findIndex((f) => f.id === anchor.field)
  return r + (c + 2) / (fields.length + 3)
}

// What an agent reads first: the schema and a page of the records a view (or an inline filter) shows, as compact text.
import { kindOf } from "./fields.ts"
import type { Condition, Field, Sort, Table, TableRecord, View } from "./types.ts"
import { findView, resolveCondition, viewFields, visibleRecords } from "./view.ts"

export const PAGE_DEFAULT = 50
export const PAGE_MAX = 200

export interface ReadQuery {
  /** A view id or name; the first view when omitted. */
  view?: string
  /** Inline conditions that replace the view's (field by id or name, select values by label or id). */
  filter?: readonly Condition[]
  sort?: readonly Sort[]
  offset?: number
  limit?: number
}
export interface TablePage {
  fields: Field[]
  /** Records the filter matched, before paging. */
  matched: number
  total: number
  offset: number
  records: TableRecord[]
}

/** The schema and one page of the records the query shows. Throws an Error with the reason when the view or a condition is bad. */
export function readPage(table: Table, q: ReadQuery = {}): TablePage {
  const base: View = findView(table, q.view) ?? fail(`no view "${q.view}"`)
  const filter = (q.filter ?? base.filter).map((c) => { const r = resolveCondition(table, c); return r.ok ? r.condition : fail(r.reason) })
  const sort = (q.sort ?? base.sort).map((s) => ({ field: (table.fields.find((f) => f.id === s.field || f.name.toLowerCase() === s.field.toLowerCase()) ?? fail(`unknown field "${s.field}"`)).id, dir: s.dir }))
  const rows = visibleRecords(table, { filter, sort })
  const offset = Math.max(0, Math.floor(q.offset ?? 0))
  const limit = Math.min(PAGE_MAX, Math.max(1, Math.floor(q.limit ?? PAGE_DEFAULT)))
  return { fields: viewFields(table, base), matched: rows.length, total: table.records.length, offset, records: rows.slice(offset, offset + limit) }
}

const fail = (m: string): never => { throw new Error(m) }
const cellText = (r: TableRecord, f: Field): string => {
  const v = r.cells[f.id]
  const kind = kindOf(f)
  return v === undefined ? "" : (kind ? kind.format(v, f) : String(v)).replace(/\s+/g, " ").replace(/\|/g, "/")
}

/** The schema (ids, types, options) and the page as `id | cell | cell` lines, cut at `maxChars` with the offset to continue. */
export function renderTable(table: Table, q: ReadQuery & { maxChars?: number } = {}): string {
  const page = readPage(table, q)
  const lines = [`${page.total} records${page.matched !== page.total ? `, ${page.matched} match` : ""}`, "fields:"]
  for (const f of table.fields) lines.push(`- ${f.id} ${f.name} (${f.type}${f.options ? `: ${f.options.map((o) => `${o.id}=${o.label}`).join(", ")}` : ""})`)
  const [shown, hidden] = [page.fields, table.fields.length - page.fields.length]
  if (hidden) lines.push(`(${hidden} hidden in this view; their cells are not shown)`)
  lines.push(`records ${page.matched ? page.offset + 1 : 0}-${page.offset + page.records.length}:`, `id | ${shown.map((f) => f.name).join(" | ")}`)
  let used = lines.join("\n").length
  for (const [i, r] of page.records.entries()) {
    const line = `${r.id} | ${shown.map((f) => cellText(r, f)).join(" | ")}`
    if (q.maxChars && used + line.length > q.maxChars && i > 0) { lines.push(`(cut: call again with offset=${page.offset + i})`); break }
    lines.push(line)
    used += line.length + 1
  }
  if (page.offset + page.records.length < page.matched && !lines.some((l) => l.startsWith("(cut"))) lines.push(`(more: call again with offset=${page.offset + page.records.length})`)
  return lines.join("\n")
}

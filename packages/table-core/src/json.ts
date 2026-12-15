// The saved version: `zorel-table` JSON with a fixed key order and one record per line, so equal tables give equal bytes and a
// diff shows the records that changed. Older versions migrate in memory; a newer version or a field type this build does not
// know opens read-only (never silently dropped).
import { hasUnknownType } from "./fields.ts"
import type { Condition, Field, Option, Sort, Table, TableRecord, Value, View } from "./types.ts"

export const FORMAT = "zorel-table"
export const CURRENT_VERSION = 1

export class TableFormatError extends Error {}

/** Pure `vN -> vN+1` steps, keyed by N. Empty while v1 is the only version; each step ships with fixtures. */
export const MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {}

const num = (n: number): number => (Object.is(n, -0) ? 0 : n)
const fail = (m: string): never => { throw new TableFormatError(m) }

const field = (f: Field): Record<string, unknown> => ({
  id: f.id, name: f.name, type: f.type,
  ...(f.options ? { options: f.options.map((o) => ({ id: o.id, label: o.label, color: o.color })) } : {}),
  ...(f.width !== undefined ? { width: num(f.width) } : {})
})

const sorted = <V,>(o: Record<string, V>): Record<string, V> => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]!]))

const view = (v: View): Record<string, unknown> => ({
  id: v.id, name: v.name,
  filter: v.filter.map((c) => ({ field: c.field, op: c.op, ...(c.value !== undefined ? { value: c.value } : {}) })),
  sort: v.sort.map((s) => ({ field: s.field, dir: s.dir })),
  hidden: v.hidden,
  ...(v.order ? { order: v.order } : {}),
  ...(v.widths ? { widths: sorted(v.widths) } : {})
})

/** Cells in field order, then any left over (a gone field's value) by id: stable whatever order the writer built them in. */
const record = (r: TableRecord, order: ReadonlyMap<string, number>): Record<string, unknown> => ({
  id: r.id, createdAt: num(r.createdAt), createdBy: r.createdBy,
  cells: Object.fromEntries(Object.keys(r.cells).sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || (a < b ? -1 : 1)).map((k) => [k, r.cells[k]!]))
})

export const serialize = (t: Table): string => {
  const order = new Map(t.fields.map((f, i) => [f.id, i]))
  return `{"format":"${FORMAT}","version":${CURRENT_VERSION},"fields":${JSON.stringify(t.fields.map(field))},"views":${JSON.stringify(t.views.map(view))},"records":[\n` +
    t.records.map((r) => `  ${JSON.stringify(record(r, order))}`).join(",\n") + `\n]}\n`
}

const obj = (x: unknown, what: string): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : fail(`${what} is not an object`))
const strOf = (x: unknown, what: string): string => (typeof x === "string" && x ? x : fail(`${what} has no id or name`))
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [])

const readField = (raw: unknown, i: number): Field => {
  const r = obj(raw, `field ${i}`)
  const f: Field = { id: strOf(r.id, `field ${i}`), name: typeof r.name === "string" ? r.name : "", type: strOf(r.type, `field ${i} type`) }
  if (Array.isArray(r.options)) {
    f.options = r.options.flatMap((o): Option[] => {
      const x = o as Record<string, unknown> | null
      return x && typeof x.id === "string" && typeof x.label === "string" ? [{ id: x.id, label: x.label, color: typeof x.color === "string" ? x.color : "gray" }] : []
    })
  }
  if (typeof r.width === "number" && Number.isFinite(r.width)) f.width = r.width
  return f
}

const readView = (raw: unknown, i: number): View => {
  const r = obj(raw, `view ${i}`)
  const v: View = {
    id: strOf(r.id, `view ${i}`), name: typeof r.name === "string" ? r.name : "Table",
    filter: Array.isArray(r.filter) ? (r.filter as Condition[]).filter((c) => c && typeof c.field === "string" && typeof c.op === "string") : [],
    sort: Array.isArray(r.sort) ? (r.sort as Sort[]).filter((s) => s && typeof s.field === "string" && (s.dir === "asc" || s.dir === "desc")) : [],
    hidden: strings(r.hidden)
  }
  if (Array.isArray(r.order)) v.order = strings(r.order)
  if (r.widths && typeof r.widths === "object") v.widths = Object.fromEntries(Object.entries(r.widths).filter(([, w]) => typeof w === "number" && Number.isFinite(w))) as Record<string, number>
  return v
}

const readRecord = (raw: unknown, i: number): TableRecord => {
  const r = obj(raw, `record ${i}`)
  const cells: Record<string, Value> = {}
  for (const [k, v] of Object.entries((r.cells as Record<string, unknown> | undefined) ?? {})) if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") cells[k] = v
  return { id: strOf(r.id, `record ${i}`), cells, createdAt: typeof r.createdAt === "number" ? r.createdAt : 0, createdBy: typeof r.createdBy === "string" ? r.createdBy : "" }
}

export interface ParsedTable { table: Table; readOnly: boolean; notice?: string }

/** A table from raw parts (what the Yjs reader and `parseTable` both use). A table always has one view. */
export const fromRaw = (raw: Record<string, unknown>): Table => {
  if (!Array.isArray(raw.fields) || !Array.isArray(raw.records)) fail("fields or records missing")
  const views = Array.isArray(raw.views) ? (raw.views as unknown[]).map(readView) : []
  return {
    fields: (raw.fields as unknown[]).map(readField),
    records: (raw.records as unknown[]).map(readRecord),
    views: views.length ? views : [{ id: "default", name: "Table", filter: [], sort: [], hidden: [] }]
  }
}

/** Reads a saved version. A newer version or an unknown field type opens read-only with a notice; older versions migrate in memory. */
export const parseTable = (input: string | unknown): ParsedTable => {
  let raw: Record<string, unknown>
  try { raw = (typeof input === "string" ? JSON.parse(input) : input) as Record<string, unknown> } catch { return fail("not valid JSON") }
  if (!raw || raw.format !== FORMAT) fail("not a zorel-table file")
  const version = raw.version
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) fail("bad version")
  for (let v = version as number; v < CURRENT_VERSION; v++) {
    const step = MIGRATIONS[v]
    if (!step) fail(`no migration from v${v}`)
    raw = step!(raw)
  }
  const table = fromRaw(raw)
  if ((version as number) > CURRENT_VERSION) return { table, readOnly: true, notice: `Saved by a newer version (v${version}); opened read-only.` }
  const unknown = table.fields.filter((f) => hasUnknownType([f])).map((f) => `${f.name} (${f.type})`)
  return unknown.length ? { table, readOnly: true, notice: `Has fields this version cannot read: ${unknown.join(", ")}; opened read-only.` } : { table, readOnly: false }
}

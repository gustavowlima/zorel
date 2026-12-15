// Views: which records show, in what order, with which columns. Pure, so the grid and the agent read the same rows.
import { kindOf, type MatchOp } from "./fields.ts"
import type { Condition, Field, Sort, Table, TableRecord, Value, View } from "./types.ts"

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A field by id, else by exact name (case-insensitive). Ids win, so a field named like another's id is still reachable. */
export const findField = (table: Pick<Table, "fields">, ref: string): Field | undefined =>
  table.fields.find((f) => f.id === ref) ?? table.fields.find((f) => same(f.name, ref))

export const findView = (table: Pick<Table, "views">, ref?: string): View | undefined =>
  ref === undefined ? table.views[0] : (table.views.find((v) => v.id === ref) ?? table.views.find((v) => same(v.name, ref)))

/** A condition as an agent or a person wrote it, resolved to ids and a stored operand; a reason when it cannot hold. */
export const resolveCondition = (table: Pick<Table, "fields">, c: Condition): { ok: true; condition: Condition } | { ok: false; reason: string } => {
  const field = findField(table, c.field)
  if (!field) return { ok: false, reason: `unknown field "${c.field}"` }
  const kind = kindOf(field)
  if (!kind) return { ok: false, reason: `field "${field.name}" has an unknown type` }
  if (c.op === "empty" || c.op === "notEmpty") return { ok: true, condition: { field: field.id, op: c.op } }
  if (!kind.ops.includes(c.op as MatchOp)) return { ok: false, reason: `"${c.op}" does not apply to ${field.type} field "${field.name}" (use ${["empty", "notEmpty", ...kind.ops].join(", ")})` }
  const parsed = c.op === "contains" && field.type === "select" ? { ok: true as const, value: c.value === undefined || c.value === null ? null : String(c.value) } : kind.parse(c.value, field)
  if (!parsed.ok) return { ok: false, reason: `value for "${field.name}": ${parsed.reason}` }
  if (parsed.value === null && kind.blank === null) return { ok: false, reason: `"${c.op}" on "${field.name}" needs a value` }
  return { ok: true, condition: { field: field.id, op: c.op, value: parsed.value ?? false } }
}

const holds = (table: Table, record: TableRecord, c: Condition): boolean => {
  const field = table.fields.find((f) => f.id === c.field)
  const kind = field && kindOf(field)
  if (!field || !kind) return true // a condition on a gone or unknown field filters nothing
  const raw = record.cells[field.id]
  if (c.op === "empty") return kind.empty(raw)
  if (c.op === "notEmpty") return !kind.empty(raw)
  const value = raw ?? kind.blank
  const operand = c.value as Value
  if (value === null) return c.op === "isNot"
  return kind.matches(value, c.op as MatchOp, operand, field)
}

const sortKeys = (table: Table, sort: readonly Sort[]) =>
  sort.flatMap((s) => {
    const field = table.fields.find((f) => f.id === s.field)
    const kind = field && kindOf(field)
    return field && kind ? [{ field, kind, sign: s.dir === "desc" ? -1 : 1 }] : []
  })

/** The records a view shows: all its conditions hold (they are ANDed), then ordered by its sort keys (empties last, ties keep creation order). */
export const visibleRecords = (table: Table, view: Pick<View, "filter" | "sort">): TableRecord[] => {
  const rows = view.filter.length ? table.records.filter((r) => view.filter.every((c) => holds(table, r, c))) : [...table.records]
  const keys = sortKeys(table, view.sort)
  if (!keys.length) return rows
  const at = new Map(table.records.map((r, i) => [r.id, i]))
  return rows.sort((a, b) => {
    for (const { field, kind, sign } of keys) {
      const [x, y] = [a.cells[field.id], b.cells[field.id]]
      const [ex, ey] = [kind.empty(x), kind.empty(y)]
      if (ex !== ey) return ex ? 1 : -1
      if (ex) continue
      const d = kind.compare(x as Value, y as Value, field)
      if (d) return d * sign
    }
    return at.get(a.id)! - at.get(b.id)!
  })
}

/** The columns a view shows, in its order: `order` first (ids), the rest in field order, hidden ones left out. */
export const viewFields = (table: Pick<Table, "fields">, view: Pick<View, "hidden" | "order">): Field[] => {
  const hidden = new Set(view.hidden)
  const byId = new Map(table.fields.map((f) => [f.id, f]))
  const first = (view.order ?? []).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
  const seen = new Set(first.map((f) => f.id))
  return [...first, ...table.fields.filter((f) => !seen.has(f.id))].filter((f) => !hidden.has(f.id))
}


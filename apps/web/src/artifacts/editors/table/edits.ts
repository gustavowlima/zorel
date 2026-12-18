// The edits a person can make, as pure functions: a Table in, the next Table out (and what the editor needs to know, such as
// the id that was created). Every one goes through table-core's `applyOps`, so the grid, the agent and the tests share the
// same rules; nothing here touches Yjs or React.
import { applyOps, findOption, FIELD_TYPES, TableError, type Field, type Option, type Sort, type Table, type Value, type View } from "@zorel/table-core"

type Ops = Parameters<typeof applyOps>[1]

const run = (t: Table, ops: Ops, by: string) => applyOps(t, ops, { by })

/** The sentence for a refused edit (table-core's own message; the codes are for machines). */
export const reasonOf = (e: unknown): string => (e instanceof TableError ? e.errors.map((x) => x.message).join("; ") : e instanceof Error ? e.message : String(e))

export const addRecord = (t: Table, by: string, cells: Record<string, Value> = {}) => {
  const r = run(t, [{ op: "addRecord", cells }], by)
  return { table: r.table, id: r.created.records[0]! }
}

/** A copy of a record right after it is not possible (records are ordered by creation), so it goes last. */
export const duplicateRecord = (t: Table, id: string, by: string) => addRecord(t, by, t.records.find((r) => r.id === id)?.cells ?? {})

export const removeRecord = (t: Table, id: string, by: string) => run(t, [{ op: "removeRecord", record: id }], by).table

export const addField = (t: Table, name: string, type: string, by: string) => {
  const r = run(t, [{ op: "addField", name, type: type as "text" }], by)
  return { table: r.table, id: r.created.fields[0]! }
}

export const renameField = (t: Table, id: string, name: string, by: string) => run(t, [{ op: "renameField", field: id, name }], by).table

export const removeField = (t: Table, id: string, by: string) => run(t, [{ op: "removeField", field: id }], by).table

/** How many values a field holds (what deleting it, or changing its type, touches). */
export const valuesIn = (t: Table, fieldId: string): number => t.records.filter((r) => r.cells[fieldId] !== undefined).length

/** What a type change would do: always applied with `force`, so the caller can ask before it empties anything. */
export const retypeField = (t: Table, id: string, type: string, by: string) => {
  const r = run(t, [{ op: "retypeField", field: id, type: type as "text", force: true }], by)
  const report = r.reports[0]
  return { table: r.table, dropped: report?.dropped ?? 0, total: report ? report.converted + report.dropped : 0 }
}

/** A field name nobody uses yet: "Field 4" while there are 3. */
export const freshName = (t: Table, label: (n: number) => string): string => {
  const taken = new Set(t.fields.map((f) => f.name.trim().toLowerCase()))
  for (let n = t.fields.length + 1; ; n++) if (!taken.has(label(n).toLowerCase())) return label(n)
}

const viewOf = (t: Table, id: string): View => t.views.find((v) => v.id === id) ?? t.views[0]!

export const setSort = (t: Table, viewId: string, sort: Sort[], by: string) => run(t, [{ op: "setView", view: viewId, sort }], by).table

export const clearFilter = (t: Table, viewId: string, by: string) => run(t, [{ op: "setView", view: viewId, filter: [] }], by).table

export const setHidden = (t: Table, viewId: string, fieldId: string, hidden: boolean, by: string) => {
  const now = viewOf(t, viewId).hidden.filter((id) => id !== fieldId)
  return run(t, [{ op: "setView", view: viewId, hidden: hidden ? [...now, fieldId] : now }], by).table
}

export const setWidth = (t: Table, viewId: string, fieldId: string, px: number, by: string) =>
  run(t, [{ op: "setView", view: viewId, widths: { ...viewOf(t, viewId).widths, [fieldId]: Math.round(px) } }], by).table

const fieldIn = (t: Table, id: string): Field => t.fields.find((f) => f.id === id)!

/** A new option (the colour rotates through the palette unless given). Returns it, so a cell can take it in the same edit. */
export const addOption = (t: Table, fieldId: string, label: string, by: string, color?: string) => {
  const r = run(t, [{ op: "addOption", field: fieldId, label, ...(color ? { color: color as "gray" } : {}) }], by)
  const option = findOption(fieldIn(r.table, fieldId), label.trim()) as Option
  return { table: r.table, option }
}

export const editOption = (t: Table, fieldId: string, optionId: string, patch: { label?: string; color?: string }, by: string) =>
  run(t, [{ op: "editOption", field: fieldId, option: optionId, ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.color ? { color: patch.color as "gray" } : {}) }], by).table

export const removeOption = (t: Table, fieldId: string, optionId: string, by: string) => run(t, [{ op: "removeOption", field: fieldId, option: optionId }], by).table

/** How many records hold an option. */
export const optionUse = (t: Table, fieldId: string, optionId: string): number => t.records.filter((r) => r.cells[fieldId] === optionId).length

/** A cell's new value, with the record it belongs to, as one edit: sets or (null) clears. */
export const withCell = (t: Table, recordId: string, fieldId: string, value: Value | null): Table => {
  const next = structuredClone(t)
  const r = next.records.find((x) => x.id === recordId)
  if (r) {
    if (value === null) delete r.cells[fieldId]
    else r.cells[fieldId] = value
  }
  return next
}

export const FIELD_TYPE_IDS: readonly string[] = Object.keys(FIELD_TYPES)

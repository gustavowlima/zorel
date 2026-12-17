// What changed between two saved versions of a table, by stable ids: fields added, removed or renamed, records added or
// removed, and the cells that differ in the records and fields both versions have. Pure; the Diff component draws it.
import type { Field, Table, TableRecord } from "@zorel/table-core"
import { draftOf } from "./draft"

export interface CellChange { readonly record: string; readonly field: string; readonly before: string | null; readonly after: string | null }
export interface TableDiff {
  readonly fieldsAdded: readonly string[]
  readonly fieldsRemoved: readonly string[]
  readonly fieldsRenamed: ReadonlyArray<{ from: string; to: string }>
  readonly recordsAdded: number
  readonly recordsRemoved: number
  readonly changes: readonly CellChange[]
}

const textOf = (field: Field, record: TableRecord): string | null => (record.cells[field.id] === undefined ? null : draftOf(field, record.cells[field.id]))

/** A record's name in a diff: its first field's text, else its id. */
const labelOf = (t: Table, r: TableRecord): string => (t.fields[0] ? textOf(t.fields[0], r) : null) || r.id

export function diffTables(a: Table, b: Table): TableDiff {
  const [before, after] = [new Map(a.fields.map((f) => [f.id, f])), new Map(b.fields.map((f) => [f.id, f]))]
  const shared = b.fields.filter((f) => before.has(f.id))
  const was = new Map(a.records.map((r) => [r.id, r]))
  const changes: CellChange[] = []
  for (const r of b.records) {
    const old = was.get(r.id)
    if (!old) continue
    for (const f of shared) {
      const [x, y] = [textOf(before.get(f.id)!, old), textOf(f, r)]
      if (x !== y) changes.push({ record: labelOf(b, r), field: f.name, before: x, after: y })
    }
  }
  const now = new Set(b.records.map((r) => r.id))
  return {
    fieldsAdded: b.fields.filter((f) => !before.has(f.id)).map((f) => f.name),
    fieldsRemoved: a.fields.filter((f) => !after.has(f.id)).map((f) => f.name),
    fieldsRenamed: shared.filter((f) => before.get(f.id)!.name !== f.name).map((f) => ({ from: before.get(f.id)!.name, to: f.name })),
    recordsAdded: b.records.filter((r) => !was.has(r.id)).length,
    recordsRemoved: a.records.filter((r) => !now.has(r.id)).length,
    changes
  }
}

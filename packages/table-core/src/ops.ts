// Table operations. `applyOps` works on a copy and is all or nothing: if any op fails it throws a TableError listing every
// failure as {index, code, message} and the input table is untouched. Ops use the contract's shape (`TableOp`).
import type { TableOp } from "@zorel/contracts/table"
import { makeOptions } from "./defaults.ts"
import { FIELD_TYPES, findOption, hasUnknownType, kindOf } from "./fields.ts"
import { isOptionColor, nextColor, OPTION_COLORS } from "./palette.ts"
import { type ErrorCode, type Field, freshId, type IdGen, LIMITS, type OpError, randomId, type Table, TableError, type TableRecord, type Value, type View } from "./types.ts"
import { findField, findView, resolveCondition } from "./view.ts"

export interface OpsOptions { idGen?: IdGen; /** the clock for new records */ now?: number; /** `person:<id>` / `agent:<id>` on new records */ by?: string }
export interface OpsReport { index: number; field: string; /** cells that kept a value */ converted: number; /** cells emptied because they did not convert (only with `force`) */ dropped: number }
export interface OpsResult { table: Table; created: { records: string[]; fields: string[] }; reports: OpsReport[] }

class Refusal extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message) }
}
const fail = (code: ErrorCode, message: string): never => { throw new Refusal(code, message) }

interface Ctx { t: Table; gen: IdGen; now: number; by: string; index: number; created: OpsResult["created"]; reports: OpsReport[] }
type Op<K extends TableOp["op"]> = Extract<TableOp, { op: K }>

const fieldOf = (c: Ctx, ref: string): Field => findField(c.t, ref) ?? fail("unknown_field", `no field "${ref}" (fields: ${c.t.fields.map((f) => f.name).join(", ") || "none"})`)
const recordOf = (c: Ctx, id: string): TableRecord => c.t.records.find((r) => r.id === id) ?? fail("unknown_record", `no record "${id}"`)
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const uniqueName = (c: Ctx, name: string, except?: Field) => {
  if (c.t.fields.some((f) => f !== except && same(f.name, name))) fail("duplicate_name", `a field named "${name}" already exists`)
}
const colorOf = (color: string | undefined, fallback: () => string): string =>
  color === undefined ? fallback() : isOptionColor(color) ? color : fail("bad_value", `unknown colour "${color}" (use ${OPTION_COLORS.join(", ")})`)

/** A raw value as the field's stored value (`null`: empty the cell). */
const valueFor = (field: Field, raw: unknown): Value | null => {
  const kind = kindOf(field) ?? fail("bad_type", `field "${field.name}" has an unknown type`)
  const p = kind!.parse(raw, field)
  return p.ok ? p.value : fail("bad_value", `"${field.name}": ${p.reason}`)
}

const put = (r: TableRecord, field: Field, value: Value | null) => {
  if (value === null) delete r.cells[field.id]
  else r.cells[field.id] = value
}

/** Drops the filters and sort keys on a field from every view. */
const dropConditions = (t: Table, fieldId: string) => {
  for (const v of t.views) {
    v.filter = v.filter.filter((c) => c.field !== fieldId)
    v.sort = v.sort.filter((s) => s.field !== fieldId)
  }
}

/** Drops a field id from every view (conditions, column lists, widths). */
const forgetInViews = (t: Table, fieldId: string) => {
  dropConditions(t, fieldId)
  for (const v of t.views) {
    v.hidden = v.hidden.filter((id) => id !== fieldId)
    if (v.order) v.order = v.order.filter((id) => id !== fieldId)
    if (v.widths) delete v.widths[fieldId]
  }
}

const ids = (c: Ctx, refs: readonly string[]) => refs.map((r) => fieldOf(c, r).id)

const OPS: { [K in TableOp["op"]]: (c: Ctx, op: Op<K>) => void } = {
  addRecord(c, op) {
    if (c.t.records.length >= LIMITS.records) fail("limit", `a table holds at most ${LIMITS.records} records`)
    if (op.id !== undefined && c.t.records.some((r) => r.id === op.id)) fail("duplicate_id", `record "${op.id}" already exists`)
    const cells: Array<[Field, Value | null]> = Object.entries(op.cells).map(([ref, raw]) => { const f = fieldOf(c, ref); return [f, valueFor(f, raw)] })
    const r: TableRecord = { id: op.id ?? freshId(c.t.records.map((x) => x.id), c.gen), cells: {}, createdAt: c.now, createdBy: c.by }
    for (const [f, v] of cells) put(r, f, v)
    c.t.records.push(r)
    c.created.records.push(r.id)
  },
  setCell(c, op) {
    const [r, f] = [recordOf(c, op.record), fieldOf(c, op.field)]
    put(r, f, valueFor(f, op.value))
  },
  removeRecord(c, op) {
    const r = recordOf(c, op.record)
    c.t.records.splice(c.t.records.indexOf(r), 1)
  },
  addField(c, op) {
    if (c.t.fields.length >= LIMITS.fields) fail("limit", `a table holds at most ${LIMITS.fields} fields`)
    uniqueName(c, op.name)
    if (!Object.hasOwn(FIELD_TYPES, op.type)) fail("bad_type", `unknown field type "${op.type}" (use ${Object.keys(FIELD_TYPES).join(", ")})`)
    if (op.options && op.type !== "select") fail("bad_type", `options only apply to select fields`)
    const labels = op.options ?? []
    if (new Set(labels.map((o) => o.label.toLowerCase())).size !== labels.length) fail("duplicate_name", "option labels must be different")
    for (const o of labels) colorOf(o.color, () => "gray")
    if (op.id !== undefined && c.t.fields.some((f) => f.id === op.id)) fail("duplicate_id", `field "${op.id}" already exists`)
    const id = op.id ?? freshId(c.t.fields.map((f) => f.id), c.gen)
    c.t.fields.push({ id, name: op.name, type: op.type, ...(op.type === "select" ? { options: makeOptions(labels, c.gen) } : {}) })
    c.created.fields.push(id)
  },
  renameField(c, op) {
    const f = fieldOf(c, op.field)
    uniqueName(c, op.name, f)
    f.name = op.name
  },
  retypeField(c, op) {
    const f = fieldOf(c, op.field)
    if (!Object.hasOwn(FIELD_TYPES, op.type)) fail("bad_type", `unknown field type "${op.type}" (use ${Object.keys(FIELD_TYPES).join(", ")})`)
    if (f.type === op.type) return
    const from = kindOf(f) ?? fail("bad_type", `field "${f.name}" has an unknown type`)
    const texts = c.t.records.flatMap((r) => (r.cells[f.id] === undefined ? [] : [{ r, text: from!.format(r.cells[f.id]!, f) }]))
    const next: Field = { id: f.id, name: f.name, type: op.type, ...(f.width !== undefined ? { width: f.width } : {}) }
    // To a select, the distinct values become its options (in first-seen order).
    if (op.type === "select") {
      const labels = [...new Set(texts.map((x) => x.text.trim()).filter(Boolean))].slice(0, LIMITS.options)
      next.options = makeOptions(labels.map((label) => ({ label })), c.gen)
    }
    const to = FIELD_TYPES[op.type]!
    const parsed = texts.map(({ r, text }) => ({ r, p: to.parse(text, next) }))
    const lost = parsed.filter((x) => !x.p.ok).length
    if (lost && !op.force) fail("cells_not_converted", `${lost} of ${texts.length} cells in "${f.name}" do not convert to ${op.type}; send force: true to empty them`)
    for (const { r, p } of parsed) put(r, next, p.ok ? p.value : null)
    f.type = op.type
    delete f.options
    if (next.options) f.options = next.options
    dropConditions(c.t, f.id) // a filter or sort made for the old type means nothing now
    c.reports.push({ index: c.index, field: f.id, converted: texts.length - lost, dropped: lost })
  },
  removeField(c, op) {
    const f = fieldOf(c, op.field)
    c.t.fields.splice(c.t.fields.indexOf(f), 1)
    for (const r of c.t.records) delete r.cells[f.id]
    forgetInViews(c.t, f.id)
  },
  addOption(c, op) {
    const f = selectOf(c, op.field)
    if (!f.options) f.options = []
    const options = f.options
    if (options.length >= LIMITS.options) fail("limit", `a field holds at most ${LIMITS.options} options`)
    if (options.some((o) => same(o.label, op.label))) fail("duplicate_name", `option "${op.label}" already exists`)
    options.push({ id: freshId(options.map((o) => o.id), c.gen), label: op.label, color: colorOf(op.color, () => nextColor(options.length)) })
  },
  editOption(c, op) {
    const f = selectOf(c, op.field)
    const o = findOption(f, op.option) ?? fail("unknown_option", `no option "${op.option}" in "${f.name}"`)
    if (op.label !== undefined && f.options!.some((x) => x !== o && same(x.label, op.label!))) fail("duplicate_name", `option "${op.label}" already exists`)
    const color = op.color === undefined ? undefined : colorOf(op.color, () => "gray")
    if (op.label !== undefined) o!.label = op.label
    if (color !== undefined) o!.color = color
  },
  removeOption(c, op) {
    const f = selectOf(c, op.field)
    const o = findOption(f, op.option) ?? fail("unknown_option", `no option "${op.option}" in "${f.name}"`)
    f.options = f.options!.filter((x) => x !== o)
    for (const r of c.t.records) if (r.cells[f.id] === o!.id) delete r.cells[f.id]
    for (const v of c.t.views) v.filter = v.filter.filter((x) => !(x.field === f.id && x.value === o!.id))
  },
  setView(c, op) {
    const v: View = findView(c.t, op.view) ?? fail("unknown_view", `no view "${op.view}"`)
    const filter = op.filter?.map((x) => { const r = resolveCondition(c.t, x); return r.ok ? r.condition : fail("bad_condition", r.reason) })
    const sort = op.sort?.map((s) => ({ field: fieldOf(c, s.field).id, dir: s.dir }))
    const [hidden, order] = [op.hidden && ids(c, op.hidden), op.order && ids(c, op.order)]
    const widths = op.widths && Object.fromEntries(Object.entries(op.widths).map(([ref, w]) => [fieldOf(c, ref).id, w]))
    if (op.name !== undefined) v.name = op.name
    if (filter) v.filter = filter
    if (sort) v.sort = sort
    if (hidden) v.hidden = hidden
    if (order) v.order = order
    if (widths) v.widths = widths
  }
}

const selectOf = (c: Ctx, ref: string): Field => {
  const f = fieldOf(c, ref)
  return f.type === "select" ? f : fail("bad_type", `"${f.name}" is a ${f.type} field, not a select`)
}

/** Apply a batch to a copy: the new table, what it created and what each type change did. Throws a TableError if any op fails. */
export function applyOps(source: Table, ops: readonly TableOp[], o: OpsOptions = {}): OpsResult {
  const bad = (code: ErrorCode, message: string): never => { throw new TableError([{ index: -1, code, message }]) }
  if (ops.length > LIMITS.ops) bad("too_many_ops", `at most ${LIMITS.ops} operations per batch`)
  if (hasUnknownType(source.fields)) bad("read_only", "this table has fields of a type this version cannot read")
  const c: Ctx = { t: structuredClone(source), gen: o.idGen ?? randomId, now: o.now ?? Date.now(), by: o.by ?? "", index: 0, created: { records: [], fields: [] }, reports: [] }
  const errors: OpError[] = []
  ops.forEach((op, index) => {
    c.index = index
    try {
      (OPS[op.op] as (c: Ctx, op: TableOp) => void)(c, op)
    } catch (e) {
      if (!(e instanceof Refusal)) throw e
      errors.push({ index, code: e.code, message: e.message })
    }
  })
  if (errors.length) throw new TableError(errors)
  return { table: c.t, created: c.created, reports: c.reports }
}

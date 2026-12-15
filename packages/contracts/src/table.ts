// Tables (spec 044 data tables): the semantic ops an agent applies to a table of typed records. Fields, records, options and
// views are named by their id or, for fields, options and views, by their exact name; `table-core` resolves and validates the
// values against the field's type. A batch is all or nothing and capped at 100.
import { Schema } from "effect"
import { PALETTE_IDS } from "./sheet.ts"

export const TABLE_OPS_MAX = 100
export const FIELD_TYPE_IDS = ["text", "number", "select", "date", "checkbox"] as const
export const CONDITION_OPS = ["is", "isNot", "contains", "empty", "notEmpty", "gt", "lt", "before", "after"] as const

const Ref = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))
const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))
const Id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))
const Color = Schema.Literals(PALETTE_IDS)
/** A cell value as an agent writes it: a string (text, an option label or id, an ISO day), a number, a boolean; null empties. */
export const TableValue = Schema.Union([Schema.String.check(Schema.isMaxLength(50_000)), Schema.Number, Schema.Boolean, Schema.Null])
export type TableValue = typeof TableValue.Type
const Cells = Schema.Record(Schema.String, TableValue)
const NewOption = Schema.Struct({ label: Name, color: Schema.optionalKey(Color) })
const FieldType = Schema.Literals(FIELD_TYPE_IDS)

export const TableCondition = Schema.Struct({ field: Ref, op: Schema.Literals(CONDITION_OPS), value: Schema.optionalKey(TableValue) }).annotate({ identifier: "TableCondition" })
export type TableCondition = typeof TableCondition.Type
export const TableSort = Schema.Struct({ field: Ref, dir: Schema.Literals(["asc", "desc"]) }).annotate({ identifier: "TableSort" })
export type TableSort = typeof TableSort.Type

export const TableOp = Schema.Union([
  Schema.Struct({ op: Schema.Literal("addRecord"), id: Schema.optionalKey(Id), cells: Cells }),
  Schema.Struct({ op: Schema.Literal("setCell"), record: Ref, field: Ref, value: TableValue }),
  Schema.Struct({ op: Schema.Literal("removeRecord"), record: Ref }),
  Schema.Struct({ op: Schema.Literal("addField"), id: Schema.optionalKey(Id), name: Name, type: FieldType, options: Schema.optionalKey(Schema.Array(NewOption).check(Schema.isMaxLength(200))) }),
  Schema.Struct({ op: Schema.Literal("renameField"), field: Ref, name: Name }),
  Schema.Struct({ op: Schema.Literal("retypeField"), field: Ref, type: FieldType, force: Schema.optionalKey(Schema.Boolean) }),
  Schema.Struct({ op: Schema.Literal("removeField"), field: Ref }),
  Schema.Struct({ op: Schema.Literal("addOption"), field: Ref, label: Name, color: Schema.optionalKey(Color) }),
  Schema.Struct({ op: Schema.Literal("editOption"), field: Ref, option: Ref, label: Schema.optionalKey(Name), color: Schema.optionalKey(Color) }),
  Schema.Struct({ op: Schema.Literal("removeOption"), field: Ref, option: Ref }),
  Schema.Struct({
    op: Schema.Literal("setView"),
    view: Schema.optionalKey(Ref), // the view's id or name; the first view when omitted
    name: Schema.optionalKey(Name),
    filter: Schema.optionalKey(Schema.Array(TableCondition).check(Schema.isMaxLength(50))),
    sort: Schema.optionalKey(Schema.Array(TableSort).check(Schema.isMaxLength(10))),
    hidden: Schema.optionalKey(Schema.Array(Ref).check(Schema.isMaxLength(200))),
    order: Schema.optionalKey(Schema.Array(Ref).check(Schema.isMaxLength(200))),
    widths: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number.check(Schema.isFinite())))
  })
]).annotate({ identifier: "TableOp" })
export type TableOp = typeof TableOp.Type

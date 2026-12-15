// Sheets (spec 044, plan section 9): what an agent may change in a workbook. Ranges are A1 text ("Tab!A1:F9"); the tool
// converts them to the canonical ids before the ops reach `sheet-core`. A batch is all or nothing.
import { Schema } from "effect"

const Range = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))
const Tab = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))
const Count = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 1000 }))
const Cell = Schema.Union([Schema.String.check(Schema.isMaxLength(50_000)), Schema.Number, Schema.Boolean, Schema.Null])

// Cell styling (sheet-core's `style.ts` owns the meaning; a test keeps these lists equal to its own). Each field is optional and only
// the ones given change; `null` clears a field. `borders` adds edges to the range ("none" removes them all).
export const PALETTE_IDS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const
export const BORDER_IDS = ["all", "outer", "inner", "bottom", "top", "left", "right", "none"] as const
/** A text or fill colour: a palette id or a custom "#rgb" / "#rrggbb" (hex-color.ts owns the rule). */
const SheetColor = Schema.Union([Schema.Literals(PALETTE_IDS), Schema.String.check(Schema.isPattern(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/))])
const Flag = Schema.optionalKey(Schema.Boolean)
const FormatFields = {
  format: Schema.optionalKey(Schema.Literals(["general", "number", "currency", "percent", "date", "text"])), // the number format
  decimals: Schema.optionalKey(Schema.NullOr(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 10 })))),
  bold: Flag,
  italic: Flag,
  underline: Flag,
  strike: Flag,
  wrap: Flag,
  align: Schema.optionalKey(Schema.NullOr(Schema.Literals(["left", "center", "right"]))),
  textColor: Schema.optionalKey(Schema.NullOr(SheetColor)),
  fillColor: Schema.optionalKey(Schema.NullOr(SheetColor)),
  borders: Schema.optionalKey(Schema.Literals(BORDER_IDS))
}

export const SheetOp = Schema.Union([
  Schema.Struct({ op: Schema.Literal("set"), range: Range, value: Cell }), // a larger range repeats the value like the fill handle; "=..." is a formula
  Schema.Struct({ op: Schema.Literal("clear"), range: Range }),
  Schema.Struct({ op: Schema.Literal("format"), range: Range, ...FormatFields }),
  Schema.Struct({ op: Schema.Literal("insert_rows"), tab: Tab, at: Count, count: Count }),
  Schema.Struct({ op: Schema.Literal("delete_rows"), tab: Tab, at: Count, count: Count }),
  Schema.Struct({ op: Schema.Literal("insert_cols"), tab: Tab, at: Count, count: Count }),
  Schema.Struct({ op: Schema.Literal("delete_cols"), tab: Tab, at: Count, count: Count }),
  Schema.Struct({ op: Schema.Literal("add_tab"), name: Tab }),
  Schema.Struct({ op: Schema.Literal("rename_tab"), tab: Tab, name: Tab }),
  Schema.Struct({ op: Schema.Literal("delete_tab"), tab: Tab }),
  Schema.Struct({ op: Schema.Literal("sort"), range: Range, by: Count, order: Schema.Literals(["asc", "desc"]) })
]).annotate({ identifier: "SheetOp" })
export type SheetOp = typeof SheetOp.Type

/** A saved version of a workbook: the file bytes' kind (xlsx) with cached values; the layout is `sheet-core`'s. */
export const SheetSnapshot = Schema.Struct({
  tabs: Schema.Array(
    Schema.Struct({
      name: Tab,
      rows: Schema.Array(Schema.Array(Cell)),
      /** Style ids by 0-based "row,col" (only cells that have a style). */
      styles: Schema.optionalKey(Schema.Record(Schema.String, Schema.String.check(Schema.isMaxLength(200))))
    })
  )
}).annotate({ identifier: "WorkbookSnapshot" })
export type SheetSnapshot = typeof SheetSnapshot.Type

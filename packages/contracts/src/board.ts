// Boards (spec 044 Appendix A): the semantic ops an agent applies; element ids are the short aliases `outline` hands out.
import { Schema } from "effect"

const Alias = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))
const Label = Schema.String.check(Schema.isMaxLength(2000))
const Where = Schema.Struct({ place: Schema.Literals(["near", "inside", "below"]), target: Alias })

export const BoardOp = Schema.Union([
  Schema.Struct({ op: Schema.Literal("add"), type: Schema.Literals(["note", "text", "shape", "frame"]), text: Label, at: Schema.optionalKey(Where) }),
  Schema.Struct({ op: Schema.Literal("update"), id: Alias, text: Schema.optionalKey(Label), color: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(32))) }),
  Schema.Struct({ op: Schema.Literal("connect"), from: Alias, to: Alias, label: Schema.optionalKey(Label) }),
  Schema.Struct({ op: Schema.Literal("move"), id: Alias, at: Where }),
  Schema.Struct({ op: Schema.Literal("arrange"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)), layout: Schema.Literals(["grid", "tree", "flow", "columns"]) }),
  Schema.Struct({ op: Schema.Literal("delete"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)) })
]).annotate({ identifier: "BoardOp" })
export type BoardOp = typeof BoardOp.Type

/** A saved version of a board: the `zorel-board` JSON, versioned. */
export const BoardSnapshot = Schema.Struct({ format: Schema.Literal("zorel-board"), version: Schema.Number, elements: Schema.Array(Schema.Unknown) }).annotate({ identifier: "BoardSnapshot" })
export type BoardSnapshot = typeof BoardSnapshot.Type

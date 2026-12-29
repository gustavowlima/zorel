// Boards (spec 044 Appendix A): the semantic ops an agent applies; element ids are the short aliases `outline` hands out.
import { Schema } from "effect"
import { ArtifactRef } from "./refs"

const Alias = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))
const Label = Schema.String.check(Schema.isMaxLength(2000))
const Where = Schema.Struct({ place: Schema.Literals(["near", "inside", "below"]), target: Alias })
// Style fields are plain short strings here: board-core validates them against its STYLE_ENUMS so a bad value answers with the
// valid list (`bad_op`), the same words for the editor and the agent. Every field is optional; old calls keep working.
const Token = Schema.String.check(Schema.isMaxLength(32))
const Dim = Schema.Number.check(Schema.isFinite())
const Point = Schema.Struct({ x: Dim, y: Dim })
/** The caller's own name for an element it is adding, to point at it later in the same batch. */
const Key = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
/** The exact place and size, in board coordinates (y grows down): x and y are the top-left corner and come together. */
const Box = { x: Schema.optionalKey(Dim), y: Schema.optionalKey(Dim), w: Schema.optionalKey(Dim), h: Schema.optionalKey(Dim) }
const StyleFields = {
  color: Schema.optionalKey(Token),
  fill: Schema.optionalKey(Token),
  stroke: Schema.optionalKey(Token),
  strokeWidth: Schema.optionalKey(Token),
  strokeStyle: Schema.optionalKey(Token),
  corner: Schema.optionalKey(Token),
  fontSize: Schema.optionalKey(Token),
  align: Schema.optionalKey(Token),
  bold: Schema.optionalKey(Schema.Boolean),
  font: Schema.optionalKey(Token),
  weight: Schema.optionalKey(Token),
  textColor: Schema.optionalKey(Token),
  fontPx: Schema.optionalKey(Dim)
}
const ConnectorFields = {
  route: Schema.optionalKey(Token),
  startHead: Schema.optionalKey(Token),
  endHead: Schema.optionalKey(Token),
  // 0..1 (validated by board-core): elbow = where the middle segment sits, curved = how far the curve bows across the line.
  bend: Schema.optionalKey(Dim),
  // The corners of a hand-drawn elbow, in board coordinates; none goes back to the automatic route.
  via: Schema.optionalKey(Schema.Array(Point).check(Schema.isMaxLength(16))),
  labelAt: Schema.optionalKey(Dim),
  fromSide: Schema.optionalKey(Token),
  toSide: Schema.optionalKey(Token)
}

export const BoardOp = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("add"), key: Schema.optionalKey(Key), type: Schema.Literals(["note", "text", "shape", "frame"]), text: Label, at: Schema.optionalKey(Where),
    shape: Schema.optionalKey(Token), noteSize: Schema.optionalKey(Token), author: Schema.optionalKey(Label), ...Box, ...StyleFields
  }),
  Schema.Struct({
    op: Schema.Literal("update"), id: Alias, text: Schema.optionalKey(Label), shape: Schema.optionalKey(Token), noteSize: Schema.optionalKey(Token), author: Schema.optionalKey(Label),
    order: Schema.optionalKey(Token), locked: Schema.optionalKey(Token), group: Schema.optionalKey(Alias), label: Schema.optionalKey(Label), ...Box, ...StyleFields, ...ConnectorFields
  }),
  Schema.Struct({
    op: Schema.Literal("connect"), from: Schema.Union([Key, Point]), to: Schema.Union([Key, Point]), label: Schema.optionalKey(Label),
    strokeWidth: Schema.optionalKey(Token), strokeStyle: Schema.optionalKey(Token), color: Schema.optionalKey(Token), ...ConnectorFields
  }),
  // The caller (the agent tool) has already resolved `ref` through the server RefResolver; the op only places the card.
  Schema.Struct({ op: Schema.Literal("embed"), ref: ArtifactRef, at: Schema.optionalKey(Where), w: Schema.optionalKey(Dim), h: Schema.optionalKey(Dim) }),
  Schema.Struct({ op: Schema.Literal("move"), id: Alias, at: Where }),
  Schema.Struct({ op: Schema.Literal("arrange"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)), layout: Schema.String.check(Schema.isMaxLength(32)) }),
  Schema.Struct({ op: Schema.Literal("delete"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)) }),
  Schema.Struct({ op: Schema.Literal("group"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)) }),
  Schema.Struct({ op: Schema.Literal("ungroup"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)) }),
  Schema.Struct({ op: Schema.Literal("lock"), ids: Schema.Array(Alias).check(Schema.isMaxLength(500)), mode: Token })
]).annotate({ identifier: "BoardOp" })
export type BoardOp = typeof BoardOp.Type

/** A saved version of a board: the `zorel-board` JSON, versioned. */
export const BoardSnapshot = Schema.Struct({ format: Schema.Literal("zorel-board"), version: Schema.Number, elements: Schema.Array(Schema.Unknown) }).annotate({ identifier: "BoardSnapshot" })
export type BoardSnapshot = typeof BoardSnapshot.Type

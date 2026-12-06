// Documents (spec 044): what an agent may change in one, and what a saved version holds. The ops are applied by
// `doc-core` on the live room; sections are named by the ids `outline` hands out.
import { Schema } from "effect"

const Markdown = Schema.String.check(Schema.isMaxLength(200_000))
const Section = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))

export const DocOp = Schema.Union([
  Schema.Struct({ op: Schema.Literal("replace_section"), section: Section, markdown: Markdown }),
  Schema.Struct({ op: Schema.Literal("insert_after"), section: Section, markdown: Markdown }),
  Schema.Struct({ op: Schema.Literal("replace_text"), find: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(10_000)), replace: Schema.String.check(Schema.isMaxLength(10_000)), section: Schema.optionalKey(Section) }),
  Schema.Struct({ op: Schema.Literal("append"), markdown: Markdown })
]).annotate({ identifier: "DocOp" })
export type DocOp = typeof DocOp.Type

/** A saved version of a document: canonical Markdown. */
export const DocSnapshot = Schema.Struct({ markdown: Markdown }).annotate({ identifier: "DocSnapshot" })
export type DocSnapshot = typeof DocSnapshot.Type

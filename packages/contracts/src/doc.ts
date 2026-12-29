// Documents (spec 044): what an agent may change in one, and what a saved version holds. The ops are applied by
// `doc-core` on the live room; sections are named by the ids `outline` hands out.
import { Schema } from "effect"
import { ArtifactRef } from "./refs"

const Markdown = Schema.String.check(Schema.isMaxLength(200_000))
const Section = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
/** A page id (as `zorel_doc_read` lists them); optional on the content ops: the first page. */
const Page = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))
const Title = Schema.String.check(Schema.isMaxLength(120))

export const DocOp = Schema.Union([
  Schema.Struct({ op: Schema.Literal("replace_section"), section: Section, markdown: Markdown, page: Schema.optionalKey(Page) }),
  Schema.Struct({ op: Schema.Literal("insert_after"), section: Section, markdown: Markdown, page: Schema.optionalKey(Page) }),
  Schema.Struct({ op: Schema.Literal("replace_text"), find: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(10_000)), replace: Schema.String.check(Schema.isMaxLength(10_000)), section: Schema.optionalKey(Section), page: Schema.optionalKey(Page) }),
  Schema.Struct({ op: Schema.Literal("append"), markdown: Markdown, page: Schema.optionalKey(Page) }),
  /** Embeds another artifact (or a part of it) as a block: after the section `after` (default: the end of the page). The reference is checked as the person acting. */
  Schema.Struct({ op: Schema.Literal("embed"), ref: ArtifactRef, after: Schema.optionalKey(Section), page: Schema.optionalKey(Page) }),
  /** Shows a `table` artifact inline as a data table block (after the section `after`, default the end of the page). Checked as the person acting. */
  Schema.Struct({ op: Schema.Literal("data_table"), table: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)), after: Schema.optionalKey(Section), page: Schema.optionalKey(Page) }),
  /** Takes a data table block off the page (the table artifact itself stays). */
  Schema.Struct({ op: Schema.Literal("remove_data_table"), table: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)), page: Schema.optionalKey(Page) }),
  Schema.Struct({ op: Schema.Literal("add_page"), title: Title, markdown: Schema.optionalKey(Markdown), after: Schema.optionalKey(Page) }),
  Schema.Struct({ op: Schema.Literal("rename_page"), page: Page, title: Title }),
  Schema.Struct({ op: Schema.Literal("delete_page"), page: Page }),
  Schema.Struct({ op: Schema.Literal("reorder_pages"), order: Schema.Array(Page) })
]).annotate({ identifier: "DocOp" })
export type DocOp = typeof DocOp.Type

/** A saved version of a document: canonical Markdown (one unnamed page), or the pages as JSON (`zorel-doc`, see doc-core `encodeDoc`). */
export const DocSnapshot = Schema.Struct({ markdown: Markdown }).annotate({ identifier: "DocSnapshot" })
export type DocSnapshot = typeof DocSnapshot.Type

/** A saved document as Markdown to read or keep outside Zorel: the pages one after the other, each under its title. A single unnamed page already is that. */
export function docMarkdown(saved: string): string {
  if (!saved.startsWith("{")) return saved
  try {
    const file = JSON.parse(saved) as { format?: unknown; pages?: ReadonlyArray<{ title: string; markdown: string }> }
    if (file.format !== "zorel-doc" || !Array.isArray(file.pages)) return saved
    return `${file.pages.map((page) => [page.title && `# ${page.title}`, page.markdown.trim()].filter(Boolean).join("\n\n")).join("\n\n")}\n`
  } catch {
    return saved // Markdown that happens to start with a brace
  }
}

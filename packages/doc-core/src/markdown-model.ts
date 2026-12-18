// The Markdown document model (blocks, runs, marks) and the helpers parse and write share (split from markdown.ts).
import type { FieldKind } from "./rich"
export interface Link {
  url: string
  /** Empty when the link has none. */
  title: string
}

export interface Marks {
  bold: boolean
  italic: boolean
  strike: boolean
  code: boolean
  link: Link | null
  /** Rich documents only (rich.ts): not part of Markdown, kept as inline HTML. Absent for a plain run. */
  underline?: boolean
  font?: Font
}

export interface Font {
  family?: string
  size?: number
  /** Text colour and highlight: a canonical "#rrggbb" (written as `color` and `background-color` in the span). */
  color?: string
  background?: string
}

/** A Markdown image kept editable (rich reading only); without it an image is a verbatim run. */
export interface Image {
  url: string
  alt: string
  title: string
}

/** A run of inline text with one set of marks. */
export interface Run {
  text: string
  marks: Marks
  /** Source Markdown kept as it was read (an image, inline HTML, a footnote reference): written back as it is. */
  verbatim: boolean
  /** An image's alt text: what a reader sees in place of the image. null for every other run. */
  alt: string | null
  image?: Image
  /** A live field (rich reading only): written `{{kind}}`, its text is the editor's to draw. */
  field?: FieldKind
}

export interface Item {
  /** A task item's checkbox; null for a plain item. */
  task: boolean | null
  blocks: Block[]
}

export interface List {
  ordered: boolean
  start: number
  /** Whether blank lines separate the items (or two blocks of one item). */
  loose: boolean
  items: Item[]
}

export type Block =
  | { kind: "paragraph"; runs: Run[] }
  /** `id`: a stable block id, written as a trailing `<!--zid:…-->` comment only when the caller asks for it (a link target). */
  | { kind: "heading"; level: number; runs: Run[]; id?: string }
  /** A collapsible section (rich only): written as `<details><summary>…</summary>…</details>`. */
  | { kind: "details"; summary: Run[]; blocks: Block[] }
  | { kind: "quote"; blocks: Block[] }
  | ({ kind: "list" } & List)
  | { kind: "code"; info: string; text: string }
  | { kind: "rule" }
  /** A table: the cells are read, the source is what is drawn and written back. */
  | { kind: "table"; header: Run[][]; rows: Run[][][]; source: string; align?: Align[] }
  /** An embedded artifact (rich only): a reference, never content; written as one `<!--zref:{json}-->` comment line. */
  | { kind: "embed"; ref: Record<string, unknown> }
  /** An inline data table (rich only): `ref` = `{ artifact, view? }` of a `table` artifact; the same comment line as an embed, marked `"as":"table"`. */
  | { kind: "dataTable"; ref: Record<string, unknown> }
  /** Markdown the editor does not model (an HTML block, a footnote definition), kept as it was written. */
  | { kind: "raw"; source: string }

/** A GFM column's alignment; null when the delimiter row sets none. */
export type Align = "left" | "right" | "center" | null

/** `rich`: read what an artifact document keeps (editable tables and images, underline and font as inline HTML). */
export interface ParseOptions {
  rich?: boolean
}

export interface Document {
  blocks: Block[]
}

export const noMarks = (): Marks => ({ bold: false, italic: false, strike: false, code: false, link: null })
export const run = (text: string, marks: Marks = noMarks()): Run => ({ text, marks, verbatim: false, alt: null })

const sameLink = (a: Link | null, b: Link | null) => (a === null || b === null ? a === b : a.url === b.url && a.title === b.title)
const sameFont = (a: Font | undefined, b: Font | undefined) => a?.family === b?.family && a?.size === b?.size && a?.color === b?.color && a?.background === b?.background
export const sameMarks = (a: Marks, b: Marks) =>
  a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code && sameLink(a.link, b.link) && !a.underline === !b.underline && sameFont(a.font, b.font)
export const isPlain = (marks: Marks) => sameMarks(marks, noMarks())

/** Merges neighbours with equal marks and drops empty runs, so that equal text has one shape. */
export function normalize(runs: Run[]): Run[] {
  const merged: Run[] = []
  for (const each of runs) {
    if (each.text === "" && !each.image && !each.field) continue
    const last = merged[merged.length - 1]
    if (last && !last.verbatim && !each.verbatim && !last.image && !each.image && !last.field && !each.field && sameMarks(last.marks, each.marks)) last.text += each.text
    else merged.push({ ...each, marks: { ...each.marks } })
  }
  return merged
}

/** The plain text of a text block (a paragraph, a heading or a code block); null for the others. */
export function blockText(block: Block): string | null {
  if (block.kind === "paragraph" || block.kind === "heading") return block.runs.map((each) => each.text).join("")
  return block.kind === "code" ? block.text : null
}

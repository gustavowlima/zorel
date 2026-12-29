// What a card shows of an artifact without opening it: a small text computed when a version is written (never at read time),
// by kind, from the saved bytes (and the live document for a board). The web draws it: a document as its first lines, a sheet as
// a mini grid, a board as its SVG. A lookup table by kind; a kind that cannot give one gives "" and the card keeps its icon.
import { readBoard } from "@zorel/board-core/yjs"
import type { EditableKind } from "@zorel/contracts/artifacts"
import { decodeDoc, pageMarkdown } from "@zorel/doc-core"
import { Effect } from "effect"
import type * as Y from "yjs"
import { kindOf, parseTable } from "@zorel/table-core"
import { KIND_ADAPTERS, type Snapshot } from "./kinds/index"
import { previewOfSnapshot } from "./kinds/sheet"

export const DOC_EXCERPT_CHARS = 400
export const SHEET_EXCERPT = { rows: 8, cols: 9, cell: 24, chars: 3800 } as const
/** A board's SVG preview is kept when it is this small; a bigger one leaves the card with its icon. */
export const BOARD_EXCERPT_CHARS = 6000

type Make = (snap: Snapshot, doc: Y.Doc) => Effect.Effect<string>

/** The first lines of a document as Markdown (a heading, a few paragraphs or bullets), cut at a line end. */
export function docExcerpt(snap: Snapshot): string {
  const text = new TextDecoder().decode(snap.bytes)
  const model = decodeDoc(text)
  const markdown = pageMarkdown(model, model.pages[0]!).replace(/\s*<!--zid:[a-z0-9]+-->/g, "").trim()
  if (markdown.length <= DOC_EXCERPT_CHARS) return markdown
  const cut = markdown.slice(0, DOC_EXCERPT_CHARS)
  const at = cut.lastIndexOf("\n")
  return (at > DOC_EXCERPT_CHARS / 2 ? cut.slice(0, at) : cut).trimEnd()
}

/** The top-left of the first tab as JSON rows of text (`[["a","b"],["1","2"]]`). */
export function sheetExcerpt(snap: Snapshot): string {
  const preview = previewOfSnapshot(snap.bytes)
  const rows = preview?.tabs[0]?.rows.slice(0, SHEET_EXCERPT.rows).map((row) => row.slice(0, SHEET_EXCERPT.cols).map((cell) => cell.slice(0, SHEET_EXCERPT.cell))) ?? []
  const json = JSON.stringify(rows)
  return rows.length === 0 || json.length > SHEET_EXCERPT.chars ? "" : json
}

/**
 * The table's real header and first records as JSON: `{"cols":[{"n":name,"k":type}],"rows":[[cell]]}`, a cell being text, a tick
 * (`true`/`false`, a checkbox) or `[label, colour]` (a select option with its palette colour). Same words the editor shows.
 */
export function tableExcerpt(snap: Snapshot): string {
  const { fields, records } = parseTable(new TextDecoder().decode(snap.bytes)).table
  const cols = fields.slice(0, SHEET_EXCERPT.cols)
  const cut = (text: string) => text.replace(/\s+/g, " ").slice(0, SHEET_EXCERPT.cell)
  const cell = (r: (typeof records)[number], f: (typeof cols)[number]): string | boolean | [string, string] => {
    const v = r.cells[f.id]
    if (v === undefined) return f.type === "checkbox" ? false : ""
    if (f.type === "checkbox") return v === true
    const option = f.type === "select" ? f.options?.find((o) => o.id === v) : undefined
    return option ? [cut(option.label), option.color] : cut(kindOf(f)?.format(v, f) ?? String(v))
  }
  if (cols.length === 0) return ""
  const json = JSON.stringify({ cols: cols.map((f) => ({ n: cut(f.name), k: f.type })), rows: records.slice(0, SHEET_EXCERPT.rows - 1).map((r) => cols.map((f) => cell(r, f))) })
  return json.length > SHEET_EXCERPT.chars ? "" : json
}

const EXCERPTS: { readonly [K in EditableKind]: Make } = {
  document: (snap) => Effect.sync(() => docExcerpt(snap)),
  sheet: (snap) => Effect.sync(() => sheetExcerpt(snap)),
  table: (snap) => Effect.sync(() => tableExcerpt(snap)),
  board: (_snap, doc) =>
    Effect.suspend(() => {
      // Each drawn element (all but a bare text or arrow) takes more than 40 characters, so past this many nothing fits.
      const drawn = readBoard(doc).elements.filter((e) => e.type !== "text" && e.type !== "arrow").length
      if (drawn > BOARD_EXCERPT_CHARS / 40) return Effect.succeed("")
      return KIND_ADAPTERS.board.preview!(doc).pipe(
        Effect.map(({ svg }) => (svg.length <= BOARD_EXCERPT_CHARS ? svg : "")),
        Effect.orElseSucceed(() => "")
      )
    })
}

/** The excerpt of a kind's version; a failure is "" (a card without a preview is not an error). */
export const excerptOf = (kind: EditableKind, snap: Snapshot, doc: Y.Doc): Effect.Effect<string> =>
  EXCERPTS[kind](snap, doc).pipe(Effect.catchDefect(() => Effect.succeed("")))

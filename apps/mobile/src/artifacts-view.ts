// What the phone shows of an artifact, as pure functions: the list grouped by day and how each kind opens (the text of a
// sheet and of a board comes from `sheetPreview` and `boardTexts` of the cores). Lookup tables by kind, never a chain on it.
import type { ArtifactKind, ArtifactMeta } from "@zorel/contracts/artifacts"
import { type ContentKind, kindOfFile } from "@zorel/contracts/content-kind"
import { type Field, findView, kindOf, parseTable, type Value, viewFields, visibleRecords } from "@zorel/table-core"
import { inlineText, parse } from "./markdown"

export type ArtifactGroup = "today" | "week" | "older"
const DAY = 86_400_000

/** Newest first: today, the last 7 days, older; empty groups left out. Local days. */
export function artifactGroups(items: ReadonlyArray<ArtifactMeta>, now = Date.now()): Array<{ key: ArtifactGroup; items: ArtifactMeta[] }> {
  const start = new Date(now).setHours(0, 0, 0, 0)
  const keyOf = (at: number): ArtifactGroup => (at >= start ? "today" : at >= start - 6 * DAY ? "week" : "older")
  const sorted = items.filter((a) => a.trashedAt === null).sort((a, b) => b.updatedAt - a.updatedAt)
  return (["today", "week", "older"] as const).flatMap((key) => {
    const group = sorted.filter((a) => keyOf(a.updatedAt) === key)
    return group.length ? [{ key, items: group }] : []
  })
}

/** How each kind opens on the phone. A file opens by its name; what a phone can't show says so. */
export type Viewer = "markdown" | "sheet" | "board" | "table" | "image" | "pdf" | "html" | "drawing" | "text" | "computer"
const VIEWER_OF: Readonly<Record<Exclude<ArtifactKind, "file">, Viewer>> = {
  document: "markdown", sheet: "sheet", board: "board", table: "table", image: "image", pdf: "pdf", html: "html", diagram: "drawing"
}
const FILE_VIEWER: Partial<Record<ContentKind, Viewer>> = { text: "text", code: "text", csv: "text", markdown: "markdown", image: "image", pdf: "pdf", html: "html", svg: "drawing" }
export const viewerOf = ({ kind, title }: Pick<ArtifactMeta, "kind" | "title">): Viewer => (kind === "file" ? (FILE_VIEWER[kindOfFile(title).kind] ?? "computer") : VIEWER_OF[kind])

/** Rows a phone lists of a sheet or a table; the rest stays on the computer. */
export const MAX_ROWS = 200

/** A saved table as its first view shows it: the visible columns, and the filtered and sorted records in words. */
export function tableRows(file: string): { head: string[]; rows: string[][] } | null {
  try {
    const { table } = parseTable(file)
    const view = findView(table)
    const fields = view ? viewFields(table, view) : table.fields
    const cell = (value: Value | undefined, f: Field) => (value === undefined ? "" : f.type === "checkbox" ? (value === true ? "✓" : "") : (kindOf(f)?.format(value, f) ?? String(value)))
    return { head: fields.map((f) => f.name), rows: (view ? visibleRecords(table, view) : table.records).map((r) => fields.map((f) => cell(r.cells[f.id], f))) }
  } catch {
    return null
  }
}

// ---------- a card's preview, from the excerpt the server keeps ----------

const MAX_LINES = 7
/** A document's first lines, their Markdown marks dropped; `head`: a heading. */
export const docLines = (markdown: string): Array<{ text: string; head: boolean }> =>
  parse(markdown)
    .flatMap((b): Array<{ text: string; head: boolean }> => {
      if (b.t === "p" || b.t === "heading") return [{ text: inlineText(b.inlines).replace(/<[^>]*>/g, "").trim(), head: b.t === "heading" }]
      if (b.t === "list") return b.items.flatMap((i) => (i.blocks[0]?.t === "p" ? [{ text: `• ${inlineText(i.blocks[0].inlines)}`, head: false }] : []))
      return []
    })
    .filter((l) => l.text !== "")
    .slice(0, MAX_LINES)

const json = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A sheet's top-left cells; anything else is none. */
export const rowsOfExcerpt = (text: string): string[][] => {
  const rows = json(text)
  return Array.isArray(rows) ? rows.filter(Array.isArray).map((row) => row.map(String)) : []
}

/** A table's field names and first records (the server's tableExcerpt), each cell in words. */
export function tableOfExcerpt(text: string): { head: string[]; rows: string[][] } | null {
  const made = json(text) as { cols?: Array<{ n: string }>; rows?: unknown[][] } | null | undefined
  if (!Array.isArray(made?.cols) || !Array.isArray(made.rows) || made.cols.length === 0) return null
  const words = (cell: unknown) => (Array.isArray(cell) ? String(cell[0]) : cell === true ? "✓" : cell === false ? "" : String(cell ?? ""))
  return { head: made.cols.map((c) => c.n), rows: made.rows.map((row) => row.map(words)) }
}

/** Whether a board's drawing shows anything: an empty board is its background alone. */
export const shownDrawing = (svg: string): boolean => svg.startsWith("<svg") && !/^<svg[^>]*>\s*<rect[^>]*\/>\s*<\/svg>$/.test(svg.trim())

// What a grid card draws on its paper: a real preview made from the excerpt the server keeps (a document's first lines, a
// sheet's top-left cells, a board's drawing), else the thumbnail, else the kind's drawn blank. One table by kind, so a new kind adds a row.
import type { ArtifactKind, ArtifactMeta } from "@zorel/client"
import { htmlTag } from "@zorel/doc-core"
import type { ReactNode } from "react"
import "../../artifacts/shared/palette.css"
import "./previews.css"
import { Blank } from "./blanks"
import { Thumb } from "./thumb"
import { cx } from "@zorel/ui"

/** A stretch of a line with the marks the document gave it (colour and highlight are allow-listed hex values). */
type Run = { text: string; color?: string; background?: string; underline?: boolean }
type Line = { kind: "h" | "li" | "p"; text: string; runs: Run[] }
const TAG = /<\/?(?:u|span)\b[^>]*>/g
const LINE_KIND: ReadonlyArray<readonly [RegExp, Line["kind"]]> = [[/^#{1,6}\s+/, "h"], [/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "li"]]
const MAX_LINES = 7

/**
 * One line's inline HTML (`<u>`, `<span style>`, the only tags the document writes) as runs of text. The tags are read, never
 * injected: a tag outside the allow-list is dropped and its text kept; an unclosed span ends with the line.
 */
export function runsOf(source: string): Run[] {
  const runs: Run[] = []
  const spans: Array<{ color?: string; background?: string }> = []
  let underline = 0
  let at = 0
  const push = (text: string) => {
    const clean = text.replace(/[*_`~]/g, "")
    if (clean === "") return
    const { color, background } = spans.at(-1) ?? {}
    runs.push({ text: clean, ...(color && { color }), ...(background && { background }), ...(underline > 0 && { underline: true }) })
  }
  for (const found of source.matchAll(TAG)) {
    push(source.slice(at, found.index))
    at = found.index + found[0].length
    const tag = htmlTag(found[0])
    if (!tag) continue
    if (tag.name === "u") underline = Math.max(0, underline + (tag.close ? -1 : 1))
    else if (tag.close) spans.pop()
    else spans.push({ ...spans.at(-1), ...(tag.font?.color && { color: tag.font.color }), ...(tag.font?.background && { background: tag.font.background }) })
  }
  push(source.slice(at))
  return runs
}

/** The excerpt's Markdown as a few typed lines: a heading, bullets and paragraphs, their inline marks dropped. */
export function linesOf(markdown: string): Line[] {
  return markdown
    .split("\n")
    .map((raw) => raw.replace(/&#32;/g, " ").trim()) // how the writer keeps a space at the edge of a line
    .filter((raw) => raw !== "" && !/^```|^<!--|^---+$/.test(raw))
    .slice(0, MAX_LINES)
    .map((raw) => {
      const [pattern, kind] = LINE_KIND.find(([re]) => re.test(raw)) ?? [null, "p" as const]
      const body = pattern ? raw.replace(pattern, "") : raw
      const runs = runsOf(body.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1"))
      return { kind, text: runs.map((r) => r.text).join(""), runs }
    })
}

// biome-ignore-start lint/suspicious/noArrayIndexKey: lines and runs are positional snippets with no ids, never reordered, and drawn aria-hidden.
function DocPreview({ text }: { text: string }) {
  return (
    <span className="art-doc" aria-hidden>
      {linesOf(text).map((line, i) => (
        <span key={i} className={cx("art-doc-" + line.kind)}>
          {line.runs.map((run, n) => (
            <span key={n} style={{ color: run.color, backgroundColor: run.background, textDecoration: run.underline ? "underline" : undefined }}>{run.text}</span>
          ))}
        </span>
      ))}
    </span>
  )
}

// biome-ignore-end lint/suspicious/noArrayIndexKey: see the matching start

/** The excerpt's rows (JSON) as a grid of cell values; anything else is no preview. */
export function rowsOfExcerpt(text: string): string[][] {
  try {
    const rows: unknown = JSON.parse(text)
    return Array.isArray(rows) ? rows.filter(Array.isArray).map((row) => row.map(String)) : []
  } catch {
    return []
  }
}

// A sheet is drawn as the editor does: lettered columns, a row-number gutter, hairline cells, numbers to the right. It is padded
// with empty cells to a screenful, so a short sheet still reads as a grid; the paper crops what does not fit.
const MIN_ROWS = 10
const MIN_COLS = 6
const NUMBER = /^[-+]?[$€£R%\s]*\d[\d.,\s]*%?$/
const letter = (i: number) => String.fromCharCode(65 + (i % 26))

// biome-ignore-start lint/suspicious/noArrayIndexKey: rows and cells are positional snippets with no ids, never reordered, and drawn aria-hidden.
function SheetPreview({ text }: { text: string }) {
  const rows = rowsOfExcerpt(text) // none is an empty sheet: the same grid, with no values
  const cols = Math.max(MIN_COLS, ...rows.map((row) => row.length))
  const padded = [...rows, ...Array.from({ length: Math.max(0, MIN_ROWS - rows.length) }, () => [] as string[])]
  return (
    <span className="art-grid-view" aria-hidden>
      <span className="art-grid-row art-grid-head">
        <span className="art-grid-gutter" />
        {Array.from({ length: cols }, (_, c) => <span key={c} className="art-grid-cell">{letter(c)}</span>)}
      </span>
      {padded.map((row, r) => (
        <span key={r} className="art-grid-row">
          <span className="art-grid-gutter">{r + 1}</span>
          {Array.from({ length: cols }, (_, c) => (
            <span key={c} className="art-grid-cell" data-num={NUMBER.test(row[c] ?? "") || undefined}>{row[c]}</span>
          ))}
        </span>
      ))}
    </span>
  )
}

// biome-ignore-end lint/suspicious/noArrayIndexKey: see the matching start

/** The table excerpt: its real field names and first records (see the server's tableExcerpt); anything else is no preview. */
type TableCell = string | boolean | [string, string]
interface TableExcerpt { cols: Array<{ n: string; k: string }>; rows: TableCell[][] }
export function tableOfExcerpt(text: string): TableExcerpt | null {
  try {
    const t: unknown = JSON.parse(text)
    const ok = typeof t === "object" && t !== null && Array.isArray((t as TableExcerpt).cols) && Array.isArray((t as TableExcerpt).rows)
    return ok && (t as TableExcerpt).cols.length > 0 ? (t as TableExcerpt) : null
  } catch {
    return null
  }
}

const TABLE_ROWS = 7
const CELL_OF: Record<string, (cell: TableCell) => ReactNode> = {
  checkbox: (cell) => <span className="art-tick" data-on={cell === true || undefined} />,
  select: (cell) => (Array.isArray(cell) ? <span className="art-tag" data-color={cell[1]}>{cell[0]}</span> : cell)
}

// biome-ignore-start lint/suspicious/noArrayIndexKey: rows and cells are positional snippets with no ids, never reordered, and drawn aria-hidden.
function TablePreview({ text }: { text: string }) {
  const table = tableOfExcerpt(text)
  if (!table) return null
  // The same path with or without records: the rows run on as empty ones to a screenful, so an empty table is a filled one without values.
  const rows = [...table.rows, ...Array.from({ length: Math.max(0, TABLE_ROWS - table.rows.length) }, () => [] as TableCell[])]
  return (
    <span className="art-table" aria-hidden>
      <span className="art-table-row art-table-head">
        {table.cols.map((c, i) => <span key={i} className="art-table-cell" data-k={c.k}>{c.n}</span>)}
      </span>
      {rows.map((row, r) => (
        <span key={r} className="art-table-row">
          {table.cols.map((c, i) => <span key={i} className="art-table-cell" data-k={c.k} data-num={c.k === "number" || undefined}>{row[i] === undefined ? null : (CELL_OF[c.k] ?? String)(row[i]!)}</span>)}
        </span>
      ))}
    </span>
  )
}

// An image element, never inline markup: a drawing cannot run anything from there.
function BoardPreview({ text }: { text: string }) {
  return <img className="art-board" alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(text)}`} />
}

// biome-ignore-end lint/suspicious/noArrayIndexKey: see the matching start

// A board with nothing drawn is the SVG's background rect alone: that is a white square on the dark theme, so it is no preview.
const EMPTY_BOARD = /^<svg[^>]*>\s*<rect[^>]*\/>\s*<\/svg>$/

const PREVIEWS: Partial<Record<ArtifactKind, (excerpt: string) => ReactNode>> = {
  document: (text) => <DocPreview text={text} />,
  sheet: (text) => <SheetPreview text={text} />,
  table: (text) => <TablePreview text={text} />,
  board: (text) => (text.startsWith("<svg") && !EMPTY_BOARD.test(text.trim()) ? <BoardPreview text={text} /> : null)
}

// A kind whose empty card is its real render with no values (a sheet is its grid), never an illustration.
const EMPTY: Partial<Record<ArtifactKind, ReactNode>> = { sheet: <SheetPreview text="[]" /> }

/** The paper of a card: the artifact's own preview when it has one, else its thumbnail, else the kind's drawn blank (blanks.tsx). */
export function Preview({ artifact }: { artifact: ArtifactMeta }) {
  const made = artifact.excerpt.trim() === "" ? null : PREVIEWS[artifact.kind]?.(artifact.excerpt)
  if (made) return <>{made}</>
  const blank = EMPTY[artifact.kind] ?? <Blank kind={artifact.kind} />
  return artifact.hasThumb ? <Thumb artifact={artifact} width={480} fallback={blank} /> : blank
}

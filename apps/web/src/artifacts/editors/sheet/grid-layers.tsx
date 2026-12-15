// The pieces of the grid that only draw: headers, a row of cells, the selection, other people's cursors, the cell editor.
// They get plain data and callbacks; the geometry comes from layout.ts and the state from the Sheet.
import { cellRef, type Finds } from "./find"
import { PresenceFlag, cx } from "@zorel/ui"
import { memo, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { HEAD_H, HEAD_W, ROW_H, type Columns, type Span } from "./layout"
import { m } from "./messages"
import type { Rect, SheetModel } from "./model"
import type { Remote } from "./presence"
import { CELL_LOOK, cellAlign, cellAttrs, cellBackground, customColors } from "./cell-style"
import type { Marker } from "./comment-anchors"
import { colName } from "./selection"
import type { Editing } from "./use-sheet"
import type { RowMap } from "./row-map"
import type { Tab } from "@zorel/sheet-core"

const range = (s: Span) => Array.from({ length: s.end - s.start }, (_, i) => s.start + i)
const HEAD = "absolute box-border flex items-center justify-center border-r border-b border-border bg-surface text-label text-fg-muted select-none data-[on]:bg-[image:linear-gradient(var(--color-accent-faint),var(--color-accent-faint))] data-[on]:text-accent-text"
export const cellId = (uid: string, r: number, c: number) => `${uid}-${r}-${c}`

/** A box of no size that stays in view while the content scrolls (the frozen panes); what it holds is positioned inside it. */
const PANE = { rows: "z-2", cols: "z-2 w-0", corner: "z-3 w-0" } as const

export const Pane = ({ edge, top = 0, left = 0, children, className }: { edge: "rows" | "cols" | "corner"; top?: number; left?: number; children: React.ReactNode; className?: string }) => (
  <div className={cx("sticky h-0", PANE[edge], className)} data-pane={edge} style={{ top: edge === "cols" ? undefined : top, left: edge === "rows" ? undefined : left }}>
    {children}
  </div>
)

export interface HeadersProps { readonly span: Span; readonly rect: Rect; readonly cols: Columns; readonly frozen: number; readonly resizable: boolean; readonly onResize: (c: number, e: React.PointerEvent) => void; readonly onReset: (c: number) => void; /** The filter button of a column header (drawn inside it), when the sheet has filters. */ readonly filter?: (c: number) => ReactNode }

export function ColumnHeaders({ span, rect, cols, frozen, resizable, onResize, onReset, filter }: HeadersProps) {
  const head = (c: number, left: number) => (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way
    <div key={c} role="columnheader" aria-colindex={c + 2} aria-label={m("columnHeader", { name: colName(c) })} className={cx(HEAD, "group/head top-0 data-[edge]:border-r-border-strong")} data-on={c >= rect.c1 && c <= rect.c2 ? "" : undefined} data-edge={c === frozen - 1 ? "" : undefined} style={{ left, width: cols.width(c), height: HEAD_H }}>
      {colName(c)}
      {filter?.(c)}
      {resizable && (
        // biome-ignore lint/a11y/useSemanticElements: a draggable column splitter, not a thematic break; <hr> cannot take pointer handlers or a resize cursor here
        <div data-part="resize" className="absolute top-0 -right-0.75 bottom-0 z-1 w-1.75 cursor-col-resize touch-none hover:bg-accent-line" role="separator" aria-orientation="vertical" aria-label={m("resizeColumn", { name: colName(c) })} onPointerDown={(e) => onResize(c, e)} onDoubleClick={(e) => { e.stopPropagation(); onReset(c) }} />
      )}
    </div>
  )
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way
    <div className="sticky top-0 z-4 border-b border-border-strong bg-surface" role="row" aria-rowindex={1} style={{ height: HEAD_H, width: HEAD_W + cols.total }}>
      {frozen > 0 && <Pane edge="cols" left={HEAD_W} className="z-5">{Array.from({ length: frozen }, (_, c) => head(c, cols.x(c)))}</Pane>}
      {/* biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant */}
      {/* biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way */}
      <div className="sticky left-0 z-5 border-r border-border-strong bg-surface" role="columnheader" aria-label={m("grid")} style={{ width: HEAD_W, height: HEAD_H }} />
      {range(span).filter((c) => c >= frozen).map((c) => head(c, HEAD_W + cols.x(c)))}
    </div>
  )
}

/** A row header draws the row's own number (a filter hides rows and a sort moves them; the numbers stay). `d` is its place on screen. */
export function RowHeaders({ span, rect, rows, frozen }: { span: Span; rect: Rect; rows: RowMap; frozen: number }) {
  const head = (d: number) => {
    const r = rows.at(d)
    return (
      // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant
      // biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way
      <div key={d} role="rowheader" aria-label={m("rowHeader", { n: r + 1 })} className={cx(HEAD, "left-0 data-[edge]:border-b-border-strong")} data-on={r >= rect.r1 && r <= rect.r2 ? "" : undefined} data-edge={d === frozen - 1 ? "" : undefined} style={{ top: d * ROW_H, width: HEAD_W, height: ROW_H }}>
        {r + 1}
      </div>
    )
  }
  return (
    <div className="sticky left-0 z-3 border-r border-border-strong bg-surface" style={{ width: HEAD_W, height: rows.count * ROW_H }}>
      {frozen > 0 && <Pane edge="rows" top={HEAD_H} className="z-5">{Array.from({ length: frozen }, (_, r) => head(r))}</Pane>}
      {range(span).filter((r) => r >= frozen).map(head)}
    </div>
  )
}

interface RowProps {
  readonly model: SheetModel; readonly tab: Tab; /** the real row and its place on screen */ readonly r: number; readonly d: number; readonly cols: Columns
  /** The columns to draw: [start, end). The frozen ones are drawn in their own pane, so the rows of a window start after them. */
  readonly start: number; readonly end: number; readonly width: number; readonly revision: number; readonly uid: string
  /** The rows frozen above and the columns frozen at the left (they only mark the edge here). */
  readonly fr: number; readonly fc: number
  /** The cells find tints, when the find bar is open with a query. */
  readonly finds?: Finds | undefined
}

const findMark = (finds: Finds | undefined, r: number, c: number) => (finds ? (finds.current === cellRef(r, c) ? "current" : finds.hits.has(cellRef(r, c)) ? "hit" : undefined) : undefined)

/** One row of visible cells. Memoised: it redraws when its window or the workbook changes, not on every scroll tick. */
export const CellRow = memo(function CellRow({ model, tab, r, d, cols, start, end, width, uid, fr, fc, finds }: RowProps) {
  const cells = []
  for (let c = start; c < end; c++) {
    const view = model.view(tab, r, c)
    const attrs = cellAttrs(view?.s)
    const find = findMark(finds, r, c)
    cells.push(
      // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant
      // biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way
      <div key={c} id={cellId(uid, r, c)} role="gridcell" aria-colindex={c + 2} className={cx(CELL_LOOK, cellAlign(view?.kind, attrs), cellBackground(attrs, find, r < fr || c < fc))} data-kind={view?.kind} {...attrs} data-edge={c === fc - 1 ? "" : undefined} data-find={find} style={{ left: cols.x(c), width: cols.width(c), ...customColors(view?.s) }}>
        {view?.text}
      </div>
    )
  }
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid container keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on absolutely positioned, windowed divs; native table elements cannot be laid out and virtualized this way
    <div role="row" aria-rowindex={d + 2} className="group/row absolute left-0" data-edge={d === fr - 1 ? "" : undefined} style={{ top: d * ROW_H, height: ROW_H, width }}>
      {cells}
    </div>
  )
})

const box = (r: Rect, cols: Columns): CSSProperties => ({ left: cols.x(r.c1), top: r.r1 * ROW_H, width: cols.x(r.c2 + 1) - cols.x(r.c1), height: (r.r2 - r.r1 + 1) * ROW_H })

/** `boxes` and `focus` are in screen rows (see RowMap): a selection over hidden rows is drawn as the runs that show. */
export function SelectionLayer({ boxes, focus, fillTo, canFill, onFillStart, cols }: { cols: Columns; boxes: readonly Rect[]; focus: { r: number; c: number } | null; fillTo: Rect | null; canFill: boolean; onFillStart: (e: React.PointerEvent) => void }) {
  const last = boxes[boxes.length - 1]
  return (
    <>
      {boxes.map((rect) => <div key={`${rect.r1}:${rect.c1}:${rect.r2}:${rect.c2}`} data-part="selection" className="pointer-events-none absolute z-4 border border-accent-line bg-accent-faint" style={box(rect, cols)} aria-hidden />)}
      {focus && <div className="pointer-events-none absolute z-4 border-2 border-accent" style={box({ r1: focus.r, c1: focus.c, r2: focus.r, c2: focus.c }, cols)} aria-hidden />}
      {fillTo && <div data-part="fill-preview" className="pointer-events-none absolute border border-dashed border-accent" style={box(fillTo, cols)} aria-hidden />}
      {canFill && last && <div data-part="fill-handle" className="absolute z-5 size-2.25 cursor-crosshair touch-none border border-canvas bg-accent" style={{ left: cols.x(last.c2 + 1) - 5, top: (last.r2 + 1) * ROW_H - 5 }} onPointerDown={onFillStart} aria-hidden />}
    </>
  )
}

export type CommentPane = "body" | "rows" | "cols" | "corner"

/** The layer a marker belongs to: a cell in a frozen row or column is drawn in that pane, or it would scroll under it. */
export const paneOfMark = (k: Pick<Marker, "r" | "c">, fr: number, fc: number): CommentPane => (k.r < fr ? (k.c < fc ? "corner" : "rows") : k.c < fc ? "cols" : "body")

/** The markers of each layer that are on screen: a frozen row or column is always in view along its own axis. */
export function marksByPane(marks: readonly Marker[], fr: number, fc: number, rowSpan: Span, colSpan: Span): Record<CommentPane, Marker[]> {
  const inRows = (k: Marker) => k.r >= rowSpan.start && k.r < rowSpan.end
  const inCols = (k: Marker) => k.c >= colSpan.start && k.c < colSpan.end
  const shown: Record<CommentPane, (k: Marker) => boolean> = { corner: () => true, rows: inCols, cols: inRows, body: (k) => inRows(k) && inCols(k) }
  const out: Record<CommentPane, Marker[]> = { body: [], rows: [], cols: [], corner: [] }
  for (const k of marks) {
    const pane = paneOfMark(k, fr, fc)
    if (shown[pane](k)) out[pane].push(k)
  }
  return out
}

/** The corner marks of the cells that hold a comment thread (the windowing is the caller's: only the markers on screen come here). */
export function CommentLayer({ marks, cols, onOpen }: { marks: readonly Marker[]; cols: Columns; onOpen: (thread: string) => void }) {
  return (
    <>
      {marks.map((k) => (
        <button
          key={`${k.r}:${k.c}`}
          type="button"
          tabIndex={-1}
          data-sheet-hook="mark"
          className="absolute z-5 -ml-3.25 size-3 cursor-pointer bg-transparent p-0 before:absolute before:top-0 before:right-0 before:size-2 before:origin-top-right before:bg-accent before:transition-transform before:duration-(--dur-fast) before:ease-out before:content-[''] before:[clip-path:polygon(0_0,100%_0,100%_100%)] hover:before:scale-140 data-[active]:before:scale-140 data-[resolved]:before:bg-fg-muted motion-reduce:before:transition-none"
          data-active={k.active || undefined}
          data-resolved={k.resolved || undefined}
          aria-label={m("commentMark", { cell: k.cell })}
          style={{ left: cols.x(k.c + 1), top: k.r * ROW_H }}
          onClick={() => onOpen(k.thread)}
        />
      ))}
    </>
  )
}

export function RemoteLayer({ remote, cols, rows }: { remote: readonly Remote[]; cols: Columns; rows: RowMap }) {
  return (
    <>
      {remote.flatMap((p) => rows.boxes(p.rect).map((rect, i) => ({ p, rect, i }))).map(({ p, rect, i }) => (
        <div key={`${p.key}-${i}`} data-part="remote" className="pointer-events-none absolute z-4 border-2 border-(--sheet-hue) data-[working]:border-dashed data-[working]:bg-[color-mix(in_srgb,var(--sheet-hue)_14%,transparent)]" data-working={p.working ? "" : undefined} style={{ ...box(rect, cols), "--sheet-hue": `hsl(${p.hue} 70% 58%)` } as CSSProperties} title={m("editingBy", { name: p.name })}>
          {i === 0 && <PresenceFlag name={p.name} color="var(--sheet-hue)" shape="cell" />}
        </div>
      ))}
    </>
  )
}

export function CellEditor({ at, cols, editing, onChange, onKey, grab }: { cols: Columns; at: { r: number; c: number }; editing: Editing; onChange: (text: string) => void; onKey: (e: KeyboardEvent<HTMLInputElement>) => void; grab: (el: HTMLInputElement) => void }) {
  const width = Math.min(480, Math.max(cols.width(at.c), editing.draft.length * 8 + 24))
  return (
    <input
      data-sheet-hook="editor"
      className="absolute z-6 box-border border-2 border-accent bg-surface px-2 text-small text-fg outline-none [font-family:inherit] aria-invalid:shadow-[inset_0_0_0_1px_var(--color-danger)]"
      value={editing.draft}
      aria-label={m("formulaBar")}
      aria-invalid={editing.invalid || undefined}
      spellCheck={false}
      autoComplete="off"
      style={{ left: cols.x(at.c), top: at.r * ROW_H, width, height: ROW_H }}
      ref={(el) => {
        if (el && editing.origin === "cell" && document.activeElement !== el) grab(el)
      }}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKey}
    />
  )
}

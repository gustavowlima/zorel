// The pieces of the grid that only draw: headers, a row of cells, the selection, other people's cursors, the cell editor.
// They get plain data and callbacks; the geometry comes from layout.ts and the state from the Sheet.
import { cellRef, type Finds } from "./find"
import { checkBoxStyles, PresenceFlag, cx } from "@zorel/ui"
import { Check, ChevronDown } from "@zorel/icons"
import { memo, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { isHidden } from "./axis"
import { FormulaInput } from "./formula-input"
import type { FormulaRef } from "./formula-refs"
import { HEAD_H, HEAD_W, type Span, type Track } from "./layout"
import { m } from "./messages"
import type { Rect, SheetModel } from "./model"
import type { Remote } from "./presence"
import { CELL_LOOK, cellAlign, cellAttrs, cellBackground, customColors, PILL_LOOK, PILL_TEXT } from "./cell-style"
import type { Marker } from "./comment-anchors"
import { colName } from "./selection"
import type { Editing } from "./use-sheet"
import type { RowMap } from "./row-map"
import type { Axis, Tab } from "@zorel/sheet-core"

const range = (s: Span) => Array.from({ length: s.end - s.start }, (_, i) => s.start + i)
const HEAD = "absolute box-border flex items-center justify-center border-r border-b border-border/60 bg-canvas text-label text-fg-muted select-none data-[on]:bg-[image:linear-gradient(var(--color-accent-faint),var(--color-accent-faint))] data-[on]:text-accent-text"
export const cellId = (uid: string, r: number, c: number) => `${uid}-${r}-${c}`

/** A box of no size that stays in view while the content scrolls (the frozen panes); what it holds is positioned inside it. */
const PANE = { rows: "z-2", cols: "z-2 w-0", corner: "z-3 w-0" } as const

export const Pane = ({ edge, top = 0, left = 0, children, className }: { edge: "rows" | "cols" | "corner"; top?: number; left?: number; children: React.ReactNode; className?: string }) => (
  <div className={cx("sticky h-0", PANE[edge], className)} data-pane={edge} style={{ top: edge === "cols" ? undefined : top, left: edge === "rows" ? undefined : left }}>
    {children}
  </div>
)

/** Between two headers with something hidden in between: a mark that brings it back. */
function Gap({ tab, axis, i, onShow }: { tab: Tab; axis: Axis; i: number; onShow: (i: number) => void }) {
  if (!isHidden(tab, axis, i - 1)) return null
  const side = axis === "cols" ? "inset-y-0 left-0 w-2 before:inset-y-1.5 before:left-0.5 before:w-0.75" : "inset-x-0 top-0 h-2 before:inset-x-3 before:top-0.5 before:h-0.75"
  return <button type="button" tabIndex={-1} data-sheet-hook="gap" className={cx("absolute z-1 cursor-default border-0 bg-transparent p-0 before:absolute before:rounded-full before:bg-fg-muted before:content-[''] hover:before:bg-accent", side)} aria-label={m(axis === "cols" ? "colUnhide" : "rowUnhide")} title={m(axis === "cols" ? "colUnhide" : "rowUnhide")} onClick={() => onShow(i)} />
}

interface HeaderActions {
  readonly tab: Tab
  /** Dragging the edge resizes and a double click resets; both and the marks of what is hidden are for who may edit. */
  readonly editable: boolean
  readonly onResize: (i: number, e: React.PointerEvent) => void
  readonly onReset: (i: number) => void
  /** Show what is hidden just before `i`. */
  readonly onShow: (i: number) => void
}
export interface HeadersProps extends HeaderActions { readonly span: Span; readonly rect: Rect; readonly cols: Track; readonly frozen: number; /** The filter button of a column header (drawn inside it), when the sheet has filters. */ readonly filter?: (c: number) => ReactNode }

export function ColumnHeaders({ span, rect, cols, frozen, tab, editable, onResize, onReset, onShow, filter }: HeadersProps) {
  const head = (c: number, left: number) => (
    <div key={c} role="columnheader" aria-colindex={c + 2} aria-label={m("columnHeader", { name: colName(c) })} className={cx(HEAD, "group/head top-0 data-[edge]:border-r-border-strong")} data-on={c >= rect.c1 && c <= rect.c2 ? "" : undefined} data-edge={c === frozen - 1 ? "" : undefined} style={{ left, width: cols.size(c), height: HEAD_H }}>
      {colName(c)}
      {filter?.(c)}
      {editable && <Gap tab={tab} axis="cols" i={c} onShow={onShow} />}
      {editable && (
        <div data-part="resize" className="absolute top-0 -right-0.75 bottom-0 z-1 w-1.75 cursor-col-resize touch-none hover:bg-accent-line" role="separator" aria-orientation="vertical" aria-label={m("resizeColumn", { name: colName(c) })} onPointerDown={(e) => onResize(c, e)} onDoubleClick={(e) => { e.stopPropagation(); onReset(c) }} />
      )}
    </div>
  )
  return (
    <div className="sticky top-0 z-4 border-b border-border bg-canvas" role="row" aria-rowindex={1} style={{ height: HEAD_H, width: HEAD_W + cols.total }}>
      {frozen > 0 && <Pane edge="cols" left={HEAD_W} className="z-5">{range({ start: 0, end: frozen }).filter((c) => cols.size(c) > 0).map((c) => head(c, cols.pos(c)))}</Pane>}
      <div className="sticky left-0 z-5 border-r border-border bg-canvas" role="columnheader" aria-label={m("grid")} style={{ width: HEAD_W, height: HEAD_H }} />
      {range(span).filter((c) => c >= frozen && cols.size(c) > 0).map((c) => head(c, HEAD_W + cols.pos(c)))}
    </div>
  )
}

/** A row header draws the row's own number (a filter hides rows and a sort moves them; the numbers stay). `d` is its place on screen. */
export function RowHeaders({ span, rect, rows, track, frozen, tab, editable, onResize, onReset, onShow }: HeaderActions & { span: Span; rect: Rect; rows: RowMap; track: Track; frozen: number }) {
  const head = (d: number) => {
    const r = rows.at(d)
    return (
      <div key={d} role="rowheader" aria-label={m("rowHeader", { n: r + 1 })} className={cx(HEAD, "left-0 data-[edge]:border-b-border-strong")} data-on={r >= rect.r1 && r <= rect.r2 ? "" : undefined} data-edge={d === frozen - 1 ? "" : undefined} style={{ top: track.pos(d), width: HEAD_W, height: track.size(d) }}>
        {r + 1}
        {editable && <Gap tab={tab} axis="rows" i={r} onShow={onShow} />}
        {editable && (
          <div data-part="resize" className="absolute right-0 -bottom-0.75 left-0 z-1 h-1.75 cursor-row-resize touch-none hover:bg-accent-line" role="separator" aria-orientation="horizontal" aria-label={m("resizeRow", { n: r + 1 })} onPointerDown={(e) => onResize(r, e)} onDoubleClick={(e) => { e.stopPropagation(); onReset(r) }} />
        )}
      </div>
    )
  }
  return (
    <div className="sticky left-0 z-3 border-r border-border bg-canvas" style={{ width: HEAD_W, height: track.total }}>
      {frozen > 0 && <Pane edge="rows" top={HEAD_H} className="z-5">{Array.from({ length: frozen }, (_, r) => head(r))}</Pane>}
      {range(span).filter((r) => r >= frozen).map(head)}
    </div>
  )
}

interface RowProps {
  readonly model: SheetModel; readonly tab: Tab; /** the real row, its place on screen and its box */ readonly r: number; readonly d: number; readonly top: number; readonly height: number; readonly cols: Track
  /** The columns to draw: [start, end). The frozen ones are drawn in their own pane, so the rows of a window start after them. */
  readonly start: number; readonly end: number; readonly width: number; readonly revision: number; readonly uid: string
  /** The rows frozen above and the columns frozen at the left (they only mark the edge here). */
  readonly fr: number; readonly fc: number
  /** The cells find tints, when the find bar is open with a query. */
  readonly finds?: Finds | undefined
}

const findMark = (finds: Finds | undefined, r: number, c: number) => (finds ? (finds.current === cellRef(r, c) ? "current" : finds.hits.has(cellRef(r, c)) ? "hit" : undefined) : undefined)

/** A checkbox cell, drawn like the app's checkbox. The grid handles the press (it is a hook), so the mark needs no handler per cell. */
const CheckMark = ({ on, label }: { on: boolean; label: string }) => (
  // biome-ignore lint/a11y/useSemanticElements: a native checkbox would take the focus and the keys from the grid
  <button type="button" role="checkbox" aria-checked={on} aria-label={m("checkbox")} tabIndex={-1} data-sheet-hook="check" data-at={label} className={cx(checkBoxStyles, "mx-auto size-4 cursor-default p-0", on && "border-primary bg-primary")}>
    {on && <Check size={12} aria-hidden />}
  </button>
)

/** Opens the options of a dropdown cell; the grid handles its press too. */
const ListArrow = ({ className }: { className: string }) => (
  <button type="button" tabIndex={-1} data-sheet-hook="list" className={cx("flex cursor-default items-center justify-center border-0 bg-transparent p-0", className)} aria-label={m("listShow")}><ChevronDown size={12} aria-hidden /></button>
)

/** One row of visible cells. Memoised: it redraws when its window or the workbook changes, not on every scroll tick. */
export const CellRow = memo(function CellRow({ model, tab, r, d, top, height, cols, start, end, width, uid, fr, fc, finds }: RowProps) {
  const cells = []
  for (let c = start; c < end; c++) {
    if (cols.size(c) === 0) continue
    const view = model.view(tab, r, c)
    const attrs = cellAttrs(view?.s)
    const find = findMark(finds, r, c)
    const pill = view?.list && view.text !== "" // its colour is on the pill, not on the cell
    cells.push(
      <div key={c} id={cellId(uid, r, c)} role="gridcell" aria-colindex={c + 2} className={cx(CELL_LOOK, cellAlign(view?.kind, attrs), cellBackground(pill ? undefined : attrs, find, d < fr || c < fc), pill && "px-1")} data-kind={view?.kind} {...attrs} data-edge={c === fc - 1 ? "" : undefined} data-find={find} style={{ left: cols.pos(c), width: cols.size(c), ...customColors(view?.s) }}>
        {view?.checked !== undefined ? <CheckMark on={view.checked} label={cellRef(r, c)} /> : pill ? (
          <span className={cx(PILL_LOOK, !attrs?.["data-tc"] && PILL_TEXT)}>
            <span className="min-w-0 flex-1 truncate">{view.text}</span>
            <ListArrow className="h-full w-6 flex-none text-current" />
          </span>
        ) : view?.text}
        {view?.list && !pill && <ListArrow className="absolute inset-y-0 right-0 w-7 text-fg-muted hover:text-fg" />}
      </div>
    )
  }
  return (
    <div role="row" aria-rowindex={d + 2} className="group/row absolute left-0" data-edge={d === fr - 1 ? "" : undefined} style={{ top, height, width }}>
      {cells}
    </div>
  )
})

/** Where the cells are: the columns, and the rows on screen. */
export interface Places { readonly cols: Track; readonly rows: Track }
const box = (r: Rect, { cols, rows }: Places): CSSProperties => ({ left: cols.pos(r.c1), top: rows.pos(r.r1), width: cols.pos(r.c2 + 1) - cols.pos(r.c1), height: rows.pos(r.r2 + 1) - rows.pos(r.r1) })

/** `boxes` and `focus` are in screen rows (see RowMap): a selection over hidden rows is drawn as the runs that show. */
export function SelectionLayer({ boxes, focus, fillTo, canFill, onFillStart, at }: { at: Places; boxes: readonly Rect[]; focus: { r: number; c: number } | null; fillTo: readonly Rect[]; canFill: boolean; onFillStart: (e: React.PointerEvent) => void }) {
  const last = boxes[boxes.length - 1]
  return (
    <>
      {boxes.map((rect) => <div key={`${rect.r1}:${rect.c1}:${rect.r2}:${rect.c2}`} data-part="selection" className="pointer-events-none absolute z-4 border border-accent-line bg-accent-faint" style={box(rect, at)} aria-hidden />)}
      {focus && <div className="pointer-events-none absolute z-4 border-2 border-accent" style={box({ r1: focus.r, c1: focus.c, r2: focus.r, c2: focus.c }, at)} aria-hidden />}
      {fillTo.map((rect) => <div key={rect.r1} data-part="fill-preview" className="pointer-events-none absolute border border-dashed border-accent" style={box(rect, at)} aria-hidden />)}
      {canFill && last && <div data-part="fill-handle" className="absolute z-5 size-2.25 cursor-crosshair touch-none border border-canvas bg-accent" style={{ left: at.cols.pos(last.c2 + 1) - 5, top: at.rows.pos(last.r2 + 1) - 5 }} onPointerDown={onFillStart} aria-hidden />}
    </>
  )
}

/** The cells the formula being typed reads, each in the colour of its reference in the text. */
export function ReferenceLayer({ refs, rows, at }: { refs: readonly FormulaRef[]; rows: RowMap; at: Places }) {
  return (
    <>
      {refs.flatMap((ref) => rows.boxes(ref.rect).map((rect) => (
        <div key={`${ref.from}:${rect.r1}`} data-part="reference" className="pointer-events-none absolute z-4 border border-(--ref) bg-[color-mix(in_srgb,var(--ref)_12%,transparent)]" style={{ ...box(rect, at), "--ref": ref.color } as CSSProperties} aria-hidden />
      )))}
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
export function CommentLayer({ marks, at, onOpen }: { marks: readonly Marker[]; at: Places; onOpen: (thread: string) => void }) {
  return (
    <>
      {marks.map((k) => (
        <button
          key={`${k.r}:${k.c}`}
          type="button"
          tabIndex={-1}
          data-sheet-hook="mark"
          className="absolute z-5 -ml-3.25 size-3 cursor-default bg-transparent p-0 before:absolute before:top-0 before:right-0 before:size-2 before:origin-top-right before:bg-accent before:transition-transform before:duration-(--dur-fast) before:ease-out before:content-[''] before:[clip-path:polygon(0_0,100%_0,100%_100%)] hover:before:scale-140 data-[active]:before:scale-140 data-[resolved]:before:bg-fg-muted motion-reduce:before:transition-none"
          data-active={k.active || undefined}
          data-resolved={k.resolved || undefined}
          aria-label={m("commentMark", { cell: k.cell })}
          style={{ left: at.cols.pos(k.c + 1), top: at.rows.pos(k.r) }}
          onClick={() => onOpen(k.thread)}
        />
      ))}
    </>
  )
}

export function RemoteLayer({ remote, at, rows }: { remote: readonly Remote[]; at: Places; rows: RowMap }) {
  return (
    <>
      {remote.flatMap((p) => rows.boxes(p.rect).map((rect, i) => ({ p, rect, i }))).map(({ p, rect, i }) => (
        <div key={`${p.key}-${i}`} data-part="remote" className="pointer-events-none absolute z-4 border-2 border-(--sheet-hue) data-[working]:border-dashed data-[working]:bg-[color-mix(in_srgb,var(--sheet-hue)_14%,transparent)]" data-working={p.working ? "" : undefined} style={{ ...box(rect, at), "--sheet-hue": `hsl(${p.hue} 70% 58%)` } as CSSProperties} title={m("editingBy", { name: p.name })}>
          {i === 0 && <PresenceFlag name={p.name} color="var(--sheet-hue)" shape="cell" />}
        </div>
      ))}
    </>
  )
}

export function CellEditor({ at, places, editing, onChange, onKey, grab }: { places: Places; at: { r: number; c: number }; editing: Editing; onChange: (text: string) => void; onKey: (e: KeyboardEvent<HTMLInputElement>) => void; grab: (el: HTMLInputElement) => void }) {
  const width = Math.min(480, Math.max(places.cols.size(at.c), editing.draft.length * 8 + 24))
  return (
    <FormulaInput
      data-sheet-hook="editor"
      className="absolute z-6 box-border border-2 border-accent bg-surface has-aria-invalid:shadow-[inset_0_0_0_1px_var(--color-danger)]"
      pad="px-1.5"
      value={editing.draft}
      caret={editing.caret}
      aria-label={m("formulaBar")}
      aria-invalid={editing.invalid !== null || undefined}
      style={{ left: places.cols.pos(at.c), top: places.rows.pos(at.r), width, height: places.rows.size(at.r) }}
      inputRef={(el) => {
        if (el && editing.origin === "cell" && document.activeElement !== el) grab(el)
      }}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKey}
    />
  )
}

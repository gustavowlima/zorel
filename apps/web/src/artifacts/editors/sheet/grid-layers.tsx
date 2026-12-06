// The pieces of the grid that only draw: headers, a row of cells, the selection, other people's cursors, the cell editor.
// They get plain data and callbacks; the geometry comes from layout.ts and the state from the Sheet.
import { PresenceFlag } from "@zorel/ui"
import { memo, type CSSProperties, type KeyboardEvent } from "react"
import { HEAD_H, HEAD_W, ROW_H, type Columns, type Span } from "./layout"
import { m } from "./messages"
import type { Rect, SheetModel } from "./model"
import type { Remote } from "./presence"
import { colName } from "./selection"
import type { Editing } from "./use-sheet"
import type { Tab } from "@zorel/sheet-core"

const range = (s: Span) => Array.from({ length: s.end - s.start }, (_, i) => s.start + i)
export const cellId = (uid: string, r: number, c: number) => `${uid}-${r}-${c}`

/** A box of no size that stays in view while the content scrolls (the frozen panes); what it holds is positioned inside it. */
export const Pane = ({ edge, top = 0, left = 0, children, className }: { edge: "rows" | "cols" | "corner"; top?: number; left?: number; children: React.ReactNode; className?: string }) => (
  <div className={`sheet-pane ${className ?? ""}`} data-pane={edge} style={{ top: edge === "cols" ? undefined : top, left: edge === "rows" ? undefined : left }}>
    {children}
  </div>
)

export interface HeadersProps { readonly span: Span; readonly rect: Rect; readonly cols: Columns; readonly frozen: number; readonly resizable: boolean; readonly onResize: (c: number, e: React.PointerEvent) => void; readonly onReset: (c: number) => void }

export function ColumnHeaders({ span, rect, cols, frozen, resizable, onResize, onReset }: HeadersProps) {
  const head = (c: number, left: number) => (
    <div key={c} role="columnheader" aria-colindex={c + 2} aria-label={m("columnHeader", { name: colName(c) })} className="sheet-head" data-on={c >= rect.c1 && c <= rect.c2 ? "" : undefined} data-edge={c === frozen - 1 ? "" : undefined} style={{ left, width: cols.width(c), height: HEAD_H }}>
      {colName(c)}
      {resizable && <div className="sheet-resize" role="separator" aria-orientation="vertical" aria-label={m("resizeColumn", { name: colName(c) })} onPointerDown={(e) => onResize(c, e)} onDoubleClick={(e) => { e.stopPropagation(); onReset(c) }} />}
    </div>
  )
  return (
    <div className="sheet-colhead" role="row" aria-rowindex={1} style={{ height: HEAD_H, width: HEAD_W + cols.total }}>
      {frozen > 0 && <Pane edge="cols" left={HEAD_W} className="sheet-pane-head">{Array.from({ length: frozen }, (_, c) => head(c, cols.x(c)))}</Pane>}
      <div className="sheet-corner" role="columnheader" aria-label={m("grid")} style={{ width: HEAD_W, height: HEAD_H }} />
      {range(span).filter((c) => c >= frozen).map((c) => head(c, HEAD_W + cols.x(c)))}
    </div>
  )
}

export function RowHeaders({ span, rect, rows, frozen }: { span: Span; rect: Rect; rows: number; frozen: number }) {
  const head = (r: number) => (
    <div key={r} role="rowheader" aria-label={m("rowHeader", { n: r + 1 })} className="sheet-head" data-on={r >= rect.r1 && r <= rect.r2 ? "" : undefined} data-edge={r === frozen - 1 ? "" : undefined} style={{ top: r * ROW_H, width: HEAD_W, height: ROW_H }}>
      {r + 1}
    </div>
  )
  return (
    <div className="sheet-rowhead" style={{ width: HEAD_W, height: rows * ROW_H }}>
      {frozen > 0 && <Pane edge="rows" top={HEAD_H} className="sheet-pane-head">{Array.from({ length: frozen }, (_, r) => head(r))}</Pane>}
      {range(span).filter((r) => r >= frozen).map(head)}
    </div>
  )
}

interface RowProps {
  readonly model: SheetModel; readonly tab: Tab; readonly r: number; readonly cols: Columns
  /** The columns to draw: [start, end). The frozen ones are drawn in their own pane, so the rows of a window start after them. */
  readonly start: number; readonly end: number; readonly width: number; readonly revision: number; readonly uid: string
  /** The rows frozen above and the columns frozen at the left (they only mark the edge here). */
  readonly fr: number; readonly fc: number
}

/** One row of visible cells. Memoised: it redraws when its window or the workbook changes, not on every scroll tick. */
export const CellRow = memo(function CellRow({ model, tab, r, cols, start, end, width, uid, fr, fc }: RowProps) {
  const cells = []
  for (let c = start; c < end; c++) {
    const view = model.view(tab, r, c)
    cells.push(
      <div key={c} id={cellId(uid, r, c)} role="gridcell" aria-colindex={c + 2} className="sheet-cell" data-kind={view?.kind} data-edge={c === fc - 1 ? "" : undefined} style={{ left: cols.x(c), width: cols.width(c) }}>
        {view?.text}
      </div>
    )
  }
  return (
    <div role="row" aria-rowindex={r + 2} className="sheet-row" data-edge={r === fr - 1 ? "" : undefined} style={{ top: r * ROW_H, height: ROW_H, width }}>
      {cells}
    </div>
  )
})

const box = (r: Rect, cols: Columns): CSSProperties => ({ left: cols.x(r.c1), top: r.r1 * ROW_H, width: cols.x(r.c2 + 1) - cols.x(r.c1), height: (r.r2 - r.r1 + 1) * ROW_H })

export function SelectionLayer({ rect, focus, fillTo, canFill, onFillStart, cols }: { cols: Columns; rect: Rect; focus: { r: number; c: number }; fillTo: Rect | null; canFill: boolean; onFillStart: (e: React.PointerEvent) => void }) {
  return (
    <>
      <div className="sheet-selection" style={box(rect, cols)} aria-hidden />
      <div className="sheet-active" style={box({ r1: focus.r, c1: focus.c, r2: focus.r, c2: focus.c }, cols)} aria-hidden />
      {fillTo && <div className="sheet-fill-preview" style={box(fillTo, cols)} aria-hidden />}
      {canFill && <div className="sheet-fill-handle" style={{ left: cols.x(rect.c2 + 1) - 5, top: (rect.r2 + 1) * ROW_H - 5 }} onPointerDown={onFillStart} aria-hidden />}
    </>
  )
}

export function RemoteLayer({ remote, cols }: { remote: readonly Remote[]; cols: Columns }) {
  return (
    <>
      {remote.map((p) => (
        <div key={p.key} className="sheet-remote" data-working={p.working ? "" : undefined} style={{ ...box(p.rect, cols), "--sheet-hue": `hsl(${p.hue} 70% 58%)` } as CSSProperties} title={m("editingBy", { name: p.name })}>
          <PresenceFlag name={p.name} color="var(--sheet-hue)" shape="cell" />
        </div>
      ))}
    </>
  )
}

export function CellEditor({ at, cols, editing, onChange, onKey, grab }: { cols: Columns; at: { r: number; c: number }; editing: Editing; onChange: (text: string) => void; onKey: (e: KeyboardEvent<HTMLInputElement>) => void; grab: (el: HTMLInputElement) => void }) {
  const width = Math.min(480, Math.max(cols.width(at.c), editing.draft.length * 8 + 24))
  return (
    <input
      className="sheet-editor"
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

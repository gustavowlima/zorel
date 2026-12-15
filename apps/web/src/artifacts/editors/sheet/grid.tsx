// The grid (spec 044 W6): a DOM grid (`role="grid"`) that draws only the rows and columns on screen. The scroller holds a
// canvas as big as the whole sheet, so the browser's own scrollbars, wheel and touch work; headers are `position: sticky`;
// pointer selection, the fill handle and the context menu read positions as arithmetic (layout.ts), never from cell nodes.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { CellEditor, CellRow, CommentLayer, ColumnHeaders, marksByPane, Pane, RemoteLayer, RowHeaders, SelectionLayer, cellId } from "./grid-layers"
import { HEAD_H, HEAD_W, ROW_H, clampWidth, columnsOf, indexAt, scrollInto, windowOf } from "./layout"
import { m } from "./messages"
import type { Rect } from "./model"
import type { Marker } from "./comment-anchors"
import type { Remote } from "./presence"
import { single, wholeCols, wholeRows, type Pos } from "./selection"
import type { GridApi } from "./use-sheet-comments"
import type { Finds } from "./find"
import { clipboardEvent, editKeyDown, gridKeyDown } from "./use-grid-keys"
import { ColumnFilter } from "./filter-menu"
import type { Sheet, Target } from "./use-sheet"

const FOOTER = 56 // the "add rows" button and its air
const DOCK_ROOM = 72 // scroll end kept clear for the floating dock (its height, its gap to the edge and some air)
const FALLBACK = { w: 900, h: 600 } // before the first measure (and in a test without layout)

type Drag = { kind: "cell" | "column" | "row"; anchor: Pos }
type Hit = { zone: "corner" | "column" | "row" | "cell"; r: number; c: number }

export interface GridProps {
  readonly sheet: Sheet
  readonly remote: readonly Remote[]
  /** The cells that hold a comment thread, and what a click on a mark does. The grid draws the ones on screen. */
  readonly marks: readonly Marker[]
  onMark(thread: string): void
  /** The grid gives the comments a way to bring a cell into view and to take the keyboard back. */
  readonly api: { current: GridApi | null }
  /** A right-click or the menu key: where, and on what. */
  onMenu(at: { x: number; y: number }, target: Target): void
  /** The cells the find bar tints. */
  readonly finds?: Finds | undefined
}

export function Grid({ sheet, remote, onMenu, marks, onMark, api, finds }: GridProps) {
  const { model, tab, sel, rect, editing, readOnly } = sheet
  const [rows, colCount] = [tab.rows.length, tab.cols.length]
  // `rows` is the sheet's real rows (selection, edits); `map.count` the rows on screen after the person's filters and sort.
  const map = sheet.rows
  const count = map.count
  const [filterCol, setFilterCol] = useState<number | null>(null)
  const [widthDraft, setWidthDraft] = useState<{ c: number; w: number } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the tab is mutable; revision is the signal that widths or columns changed under the same object
  const columns = useMemo(() => columnsOf(tab.cols, tab.widths, widthDraft), [tab, tab.cols, tab.widths, widthDraft, model.revision])
  // The panes that stay in view: at most every row / column but one, so something always scrolls.
  const fr = Math.min(tab.freeze?.rows ?? 0, Math.max(0, count - 1))
  const fc = Math.min(tab.freeze?.cols ?? 0, Math.max(0, colCount - 1))
  const frozenW = columns.x(fc)
  const frozenH = fr * ROW_H
  const scroller = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const [view, setView] = useState(FALLBACK)
  const [fillTo, setFillTo] = useState<Rect | null>(null)
  const filling = useRef<Rect | null>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const uid = useId()

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => el.clientWidth && setView({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const onScroll = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const el = scroller.current
      if (el) setScroll({ top: el.scrollTop, left: el.scrollLeft })
    })
  }, [])

  const rowSpan = useMemo(() => windowOf(scroll.top, view.h - HEAD_H, ROW_H, count), [scroll.top, view.h, count])
  const colSpan = useMemo(() => columns.window(scroll.left, view.w - HEAD_W), [columns, scroll.left, view.w])

  const reveal = useCallback((p: Pos) => {
    const el = scroller.current
    if (!el) return
    // A cell in a frozen pane is always in view; any other must clear the pane that covers the edge.
    const d = map.of(p.r) >= 0 ? map.of(p.r) : map.nearest(p.r)
    const top = d < fr ? el.scrollTop : scrollInto(d * ROW_H, (d + 1) * ROW_H, el.scrollTop, el.clientHeight - HEAD_H || FALLBACK.h - HEAD_H, frozenH)
    const left = p.c < fc ? el.scrollLeft : scrollInto(columns.x(p.c), columns.x(p.c + 1), el.scrollLeft, el.clientWidth - HEAD_W || FALLBACK.w - HEAD_W, frozenW)
    el.scrollTop = top
    el.scrollLeft = left
    setScroll({ top, left })
  }, [columns, map, fr, fc, frozenH, frozenW])

  useEffect(() => {
    api.current = { reveal, focus: () => grid.current?.focus({ preventScroll: true }) }
    return () => {
      api.current = null
    }
  }, [api, reveal])

  // The grid has focus unless a cell is being typed into; when typing ends it gets focus back.
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) grid.current?.focus({ preventScroll: true })
    wasEditing.current = editing !== null
  }, [editing])

  const hitAt = (e: { clientX: number; clientY: number }): Hit | null => {
    const el = scroller.current
    if (!el) return null
    const box = el.getBoundingClientRect()
    const [x, y] = [e.clientX - box.left, e.clientY - box.top]
    if (x > el.clientWidth || y > el.clientHeight) return null // a scrollbar
    // A frozen pane does not scroll: a pointer inside it reads positions from the top-left, the rest adds the scroll.
    const [px, py] = [x - HEAD_W, y - HEAD_H]
    const c = columns.at(px < frozenW ? px : px + el.scrollLeft)
    const d = indexAt(py < frozenH ? py : py + el.scrollTop, ROW_H, count)
    const zone = x < HEAD_W && y < HEAD_H ? "corner" : y < HEAD_H ? "column" : x < HEAD_W ? "row" : "cell"
    if (d < 0 && (zone === "cell" || zone === "row")) return null // every row is filtered out: nothing to hit below the headers
    const r = d < 0 ? 0 : map.at(d)
    return { zone, r, c }
  }

  const dims = { rows, cols: colCount }
  const drive = (hit: Hit, d: Drag) => {
    if (d.kind === "column") sheet.select(wholeCols(d.anchor.c, hit.c, dims))
    else if (d.kind === "row") sheet.select(wholeRows(d.anchor.r, hit.r, dims))
    else sheet.select({ anchor: d.anchor, focus: { r: hit.r, c: hit.c } })
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-sheet-hook]")) return
    const hit = hitAt(e)
    if (!hit) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    grid.current?.focus({ preventScroll: true })
    if (hit.zone === "corner") return sheet.select({ anchor: { r: 0, c: 0 }, focus: { r: rows - 1, c: colCount - 1 } })
    // Shift keeps the old anchor and extends from it; otherwise the pressed cell, row or column is the new anchor.
    const keep = e.shiftKey ? sel.anchor : { r: hit.r, c: hit.c }
    drag.current = { kind: hit.zone, anchor: hit.zone === "cell" ? keep : hit.zone === "column" ? { r: 0, c: keep.c } : { r: keep.r, c: 0 } }
    drive(hit, drag.current)
  }
  const onPointerMove = (e: PointerEvent) => {
    const hit = drag.current && hitAt(e)
    if (hit && drag.current) drive(hit, drag.current)
  }
  const onPointerUp = () => {
    drag.current = null
  }

  // Dragging the right edge of a column header: the width follows the pointer locally, and is written once on release.
  const startResize = (c: number, e: PointerEvent) => {
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture?.(e.pointerId)
    const [x0, w0] = [e.clientX, columns.width(c)]
    let last = w0
    const move = (ev: globalThis.PointerEvent) => {
      last = clampWidth(w0 + ev.clientX - x0)
      setWidthDraft({ c, w: last })
    }
    const done = (ev: globalThis.PointerEvent) => {
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", done)
      el.removeEventListener("pointercancel", done)
      setWidthDraft(null)
      if (ev.type === "pointerup" && last !== w0) sheet.setWidth(c, last)
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", done)
    el.addEventListener("pointercancel", done)
  }

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const hit = hitAt(e)
    if (!hit) return
    const inside = hit.r >= rect.r1 && hit.r <= rect.r2 && hit.c >= rect.c1 && hit.c <= rect.c2
    if (hit.zone === "cell" && !inside) sheet.select(single({ r: hit.r, c: hit.c }))
    const target: Target = hit.zone === "column" ? { kind: "column", c: hit.c } : hit.zone === "row" ? { kind: "row", r: hit.r } : { kind: "cell" }
    if (hit.zone !== "corner") onMenu({ x: e.clientX, y: e.clientY }, target)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const hit = hitAt(e)
    if (hit?.zone === "cell" && !(e.target as HTMLElement).closest("[data-sheet-hook=editor]")) sheet.startEdit()
  }

  // The fill handle: drag from the corner of the selection; the preview grows along one axis, release repeats the cells.
  const startFill = (e: PointerEvent) => {
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture?.(e.pointerId)
    const move = (ev: globalThis.PointerEvent) => {
      const hit = hitAt(ev)
      if (!hit) return
      const down = hit.r > rect.r2 ? hit.r - rect.r2 : rect.r1 - hit.r
      const side = hit.c > rect.c2 ? hit.c - rect.c2 : rect.c1 - hit.c
      const vertical = hit.r >= rect.r1 && hit.r <= rect.r2 ? false : hit.c >= rect.c1 && hit.c <= rect.c2 ? true : down >= side
      filling.current = vertical ? { ...rect, r1: Math.min(rect.r1, hit.r), r2: Math.max(rect.r2, hit.r) } : { ...rect, c1: Math.min(rect.c1, hit.c), c2: Math.max(rect.c2, hit.c) }
      setFillTo(filling.current)
    }
    const done = (ev: globalThis.PointerEvent) => {
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", done)
      el.removeEventListener("pointercancel", done)
      const to = filling.current
      filling.current = null
      setFillTo(null)
      if (to && ev.type === "pointerup") sheet.fill(rect, to)
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", done)
    el.addEventListener("pointercancel", done)
  }

  const page = Math.max(1, Math.floor((view.h - HEAD_H) / ROW_H) - 1)
  const openMenuAtFocus = () => {
    const box = scroller.current?.getBoundingClientRect()
    if (!box) return
    const d = Math.max(0, map.of(sel.focus.r))
    const [x, y] = [box.left + HEAD_W + columns.x(sel.focus.c + 1) - (sel.focus.c < fc ? 0 : scroll.left), box.top + HEAD_H + (d + 1) * ROW_H - (d < fr ? 0 : scroll.top)]
    onMenu({ x: Math.min(x, box.right - 8), y: Math.min(y, box.bottom - 8) }, { kind: "cell" })
  }

  const row = (d: number, start: number, end: number) => (
    <CellRow key={d} model={model} tab={tab} r={map.at(d)} d={d} cols={columns} start={start} end={end} width={columns.total} revision={model.revision} uid={uid} fr={fr} fc={fc} finds={finds} />
  )
  /** The rows [r0, r1) of columns [c0, c1) for a frozen pane; `skip` rows at the top belong to the pane above. */
  const pane = (r0: number, r1: number, c0: number, c1: number, skip = 0) =>
    Array.from({ length: Math.max(0, r1 - Math.max(r0, skip)) }, (_, i) => row(Math.max(r0, skip) + i, c0, c1))
  // Comment marks follow their cell to its place on screen; one on a hidden row is not drawn.
  const placed = useMemo(() => (map.changed ? marks.flatMap((k) => (map.of(k.r) >= 0 ? [{ ...k, r: map.of(k.r) }] : [])) : marks), [marks, map])
  const layered = marksByPane(placed, fr, fc, rowSpan, colSpan)
  const rowsToDraw = Array.from({ length: rowSpan.end - rowSpan.start }, (_, i) => rowSpan.start + i)
  return (
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on a windowed, absolutely positioned div; a native <table> cannot be virtualized this way
    <div
      ref={grid}
      className="relative min-h-0 flex-1 border-t border-border outline-none"
      role="grid"
      aria-label={m("grid")}
      aria-rowcount={count + 1}
      aria-colcount={colCount + 1}
      aria-readonly={readOnly || undefined}
      aria-multiselectable
      aria-activedescendant={editing ? undefined : cellId(uid, sel.focus.r, sel.focus.c)}
      tabIndex={0}
      onKeyDown={(e) => gridKeyDown(e, { sheet, page, reveal, openMenu: openMenuAtFocus, openFilter: (c) => (reveal({ r: sel.focus.r, c }), setFilterCol(c)) })}
      onCopy={(e) => clipboardEvent(e, sheet)}
      onCut={(e) => clipboardEvent(e, sheet)}
      onPaste={(e) => clipboardEvent(e, sheet)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer drag-select and resize surface; the keyboard is handled by the focusable grid element above */}
      <div ref={scroller} data-part="scroller" className="absolute inset-0 overflow-auto overscroll-contain" onScroll={onScroll} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onContextMenu={onContextMenu} onDoubleClick={onDoubleClick}>
        <div className="relative" style={{ width: HEAD_W + columns.total, height: HEAD_H + count * ROW_H + (readOnly ? 0 : FOOTER + DOCK_ROOM) }}>
          <ColumnHeaders span={colSpan} rect={rect} cols={columns} frozen={fc} resizable={!readOnly} onResize={startResize} onReset={(c) => sheet.setWidth(c, null)} filter={(c) => <ColumnFilter sheet={sheet} c={c} open={filterCol === c} onOpenChange={(open) => setFilterCol(open ? c : null)} />} />
          <RowHeaders span={rowSpan} rect={rect} rows={map} frozen={fr} />
          <div className="absolute z-1" style={{ left: HEAD_W, top: HEAD_H, width: columns.total, height: count * ROW_H }}>
            {fr > 0 && <Pane edge="rows" top={HEAD_H}>{pane(0, fr, Math.max(colSpan.start, fc), colSpan.end)}<CommentLayer marks={layered.rows} cols={columns} onOpen={onMark} /></Pane>}
            {fc > 0 && <Pane edge="cols" left={HEAD_W}>{pane(rowSpan.start, rowSpan.end, 0, fc, fr)}<CommentLayer marks={layered.cols} cols={columns} onOpen={onMark} /></Pane>}
            {fr > 0 && fc > 0 && <Pane edge="corner" top={HEAD_H} left={HEAD_W}>{pane(0, fr, 0, fc)}<CommentLayer marks={layered.corner} cols={columns} onOpen={onMark} /></Pane>}
            {rowsToDraw.filter((r) => r >= fr).map((r) => row(r, Math.max(colSpan.start, fc), colSpan.end))}
            <CommentLayer marks={layered.body} cols={columns} onOpen={onMark} />
            <RemoteLayer remote={remote} cols={columns} rows={map} />
            <SelectionLayer cols={columns} boxes={map.boxes(rect)} focus={map.of(sel.focus.r) >= 0 ? { r: map.of(sel.focus.r), c: sel.focus.c } : null} fillTo={fillTo} canFill={!readOnly && !editing && !map.changed} onFillStart={startFill} />
            {editing && <CellEditor at={{ r: Math.max(0, map.of(sel.focus.r)), c: sel.focus.c }} cols={columns} editing={editing} onChange={sheet.setDraft} onKey={(e) => editKeyDown(e, sheet, () => grid.current?.focus({ preventScroll: true }))} grab={(el) => el.focus({ preventScroll: true })} />}
          </div>
          {!readOnly && (
            <button type="button" data-sheet-hook="more" className="absolute h-(--control-h-sm) cursor-default rounded-item bg-control px-3 text-small text-fg-secondary hover:bg-(--color-bg-control-hover)" style={{ left: HEAD_W, top: HEAD_H + count * ROW_H + 12 }} onClick={sheet.growRows}>
              {m("addRows")}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}


// The grid (spec 044 W6): a DOM grid (`role="grid"`) that draws only the rows and columns on screen. The scroller holds a
// canvas as big as the whole sheet, so the browser's own scrollbars, wheel and touch work; headers are `position: sticky`;
// pointer selection, the fill handle and the context menu read positions as arithmetic (layout.ts), never from cell nodes.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { locale } from "@zorel/i18n"
import { hiddenAround } from "./axis"
import { CellEditor, CellRow, CommentLayer, ColumnHeaders, marksByPane, Pane, ReferenceLayer, RemoteLayer, RowHeaders, SelectionLayer, cellId, type Places } from "./grid-layers"
import { refsOf, spotAt, type Spot } from "./formula-refs"
import { HEAD_H, HEAD_W, ROW_H, clampHeight, clampWidth, columnsOf, rowsOf, scrollInto, type Draft } from "./layout"
import { OptionList } from "./option-list"
import { m } from "./messages"
import type { Axis } from "@zorel/sheet-core"
import type { Rect } from "./model"
import type { Marker } from "./comment-anchors"
import type { Remote } from "./presence"
import { rectOf, single, wholeCols, wholeRows, type Pos, type Sel } from "./selection"
import type { GridApi } from "./use-sheet-comments"
import type { Finds } from "./find"
import { clipboardEvent, editKeyDown, gridKeyDown } from "./use-grid-keys"
import { ColumnFilter } from "./filter-menu"
import type { Sheet, Target } from "./use-sheet"

const FOOTER = 56 // the "add rows" button and its air
const DOCK_ROOM = 72 // scroll end kept clear for the floating dock (its height, its gap to the edge and some air)
const FALLBACK = { w: 900, h: 600 } // before the first measure (and in a test without layout)

/** The controls inside cells, whose press the grid handles. */
const IN_CELL: readonly string[] = ["check", "list"]
const FROZEN_SHARE = 0.7 // of the viewport at most, so something always scrolls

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
  const [draft, setDraft] = useState<{ axis: Axis; size: Draft } | null>(null)
  const columns = useMemo(() => columnsOf(tab.cols, tab.widths, draft?.axis === "cols" ? draft.size : null, tab.hiddenCols), [tab, tab.cols, tab.widths, draft, model.revision])
  const lines = useMemo(() => rowsOf(map, tab.rows, tab.heights, draft?.axis === "rows" ? draft.size : null), [map, tab, tab.heights, draft, model.revision])
  const places = useMemo<Places>(() => ({ cols: columns, rows: lines }), [columns, lines])
  const scroller = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const [view, setView] = useState(FALLBACK)
  // The panes that stay in view: never every row or column, nor most of the viewport, so something always scrolls. A hidden row is not on screen; a hidden column is, with no width.
  let [fr, fc] = [0, 0]
  while (fr < count - 1 && map.at(fr) < (tab.freeze?.rows ?? 0) && lines.pos(fr + 1) <= FROZEN_SHARE * view.h) fr++
  while (fc < Math.min(tab.freeze?.cols ?? 0, colCount - 1) && columns.pos(fc + 1) <= FROZEN_SHARE * view.w) fc++
  const frozenW = columns.pos(fc)
  const frozenH = lines.pos(fr)
  const [fillTo, setFillTo] = useState<Rect | null>(null)
  const filling = useRef<Rect | null>(null)
  const drag = useRef<Drag | null>(null)
  /** A reference being picked with the pointer for the formula in the editor: where it is in the text, and the cells it started on. */
  const picking = useRef<{ drag: Drag; spot: Spot } | null>(null)
  const [listFor, setListFor] = useState<Element | null>(null)
  /** Whether the press on a dropdown's arrow opens its options (one that found them open just closed them). */
  const listPress = useRef(false)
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

  const rowSpan = useMemo(() => lines.window(scroll.top, view.h - HEAD_H), [lines, scroll.top, view.h])
  const colSpan = useMemo(() => columns.window(scroll.left, view.w - HEAD_W), [columns, scroll.left, view.w])

  const reveal = useCallback((p: Pos) => {
    const el = scroller.current
    if (!el) return
    // A cell in a frozen pane is always in view; any other must clear the pane that covers the edge.
    const d = map.of(p.r) >= 0 ? map.of(p.r) : map.nearest(p.r)
    const top = d < fr ? el.scrollTop : scrollInto(lines.pos(d), lines.pos(d + 1), el.scrollTop, el.clientHeight - HEAD_H || FALLBACK.h - HEAD_H, frozenH)
    const left = p.c < fc ? el.scrollLeft : scrollInto(columns.pos(p.c), columns.pos(p.c + 1), el.scrollLeft, el.clientWidth - HEAD_W || FALLBACK.w - HEAD_W, frozenW)
    el.scrollTop = top
    el.scrollLeft = left
    setScroll({ top, left })
  }, [columns, lines, map, fr, fc, frozenH, frozenW])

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
    const d = count ? lines.at(py < frozenH ? py : py + el.scrollTop) : -1
    const zone = x < HEAD_W && y < HEAD_H ? "corner" : y < HEAD_H ? "column" : x < HEAD_W ? "row" : "cell"
    if (d < 0 && (zone === "cell" || zone === "row")) return null // every row is filtered out: nothing to hit below the headers
    const r = d < 0 ? 0 : map.at(d)
    return { zone, r, c }
  }

  const dims = { rows, cols: colCount }
  const reach = (hit: Hit, d: Drag): Sel => (d.kind === "column" ? wholeCols(d.anchor.c, hit.c, dims) : d.kind === "row" ? wholeRows(d.anchor.r, hit.r, dims) : { anchor: d.anchor, focus: { r: hit.r, c: hit.c } })
  const drive = (hit: Hit, d: Drag) => sheet.select(reach(hit, d))

  /** While a formula is typed and its caret is where a reference may go, a press on the grid names cells instead of leaving the cell. */
  const startPick = (hit: Hit): boolean => {
    const input = document.activeElement
    const spot = editing && input instanceof HTMLInputElement && hit.zone !== "corner" ? spotAt(editing.draft, input.selectionStart ?? 0, locale()) : null
    if (!spot || hit.zone === "corner") return false
    const from: Drag = { kind: hit.zone, anchor: { r: hit.zone === "column" ? 0 : hit.r, c: hit.zone === "row" ? 0 : hit.c } }
    picking.current = { drag: from, spot: sheet.pick(spot, rectOf(reach(hit, from))) }
    return true
  }
  /** What a press does on a control inside a cell; the cell becomes the active one first. */
  const pressControl = (el: HTMLElement, hit: Hit) => {
    const at = { r: hit.r, c: hit.c }
    sheet.select(single(at))
    grid.current?.focus({ preventScroll: true })
    if (el.dataset.sheetHook === "check") sheet.toggleCheck(at)
    else listPress.current = !readOnly && !listFor
  }
  // The options open when the press ends: the menu closes on any press outside it, and this one would be.
  const onClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest("[data-sheet-hook=list]")
    if (el && listPress.current) setListFor(el.closest("[role=gridcell]"))
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    const hit = hitAt(e)
    const control = (e.target as HTMLElement).closest<HTMLElement>("[data-sheet-hook]")
    if (!hit || (control && !IN_CELL.includes(control.dataset.sheetHook!))) return // the control handles its own press
    const picked = startPick(hit)
    if (control && !picked) return pressControl(control, hit)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (picked) return
    grid.current?.focus({ preventScroll: true })
    if (hit.zone === "corner") return sheet.select({ anchor: { r: 0, c: 0 }, focus: { r: rows - 1, c: colCount - 1 } })
    // Shift keeps the old anchor and extends from it; otherwise the pressed cell, row or column is the new anchor.
    const keep = e.shiftKey ? sel.anchor : { r: hit.r, c: hit.c }
    drag.current = { kind: hit.zone, anchor: hit.zone === "cell" ? keep : hit.zone === "column" ? { r: 0, c: keep.c } : { r: keep.r, c: 0 } }
    drive(hit, drag.current)
  }
  const onPointerMove = (e: PointerEvent) => {
    const hit = (drag.current ?? picking.current) && hitAt(e)
    if (hit && picking.current) picking.current.spot = sheet.pick(picking.current.spot, rectOf(reach(hit, picking.current.drag)))
    else if (hit && drag.current) drive(hit, drag.current)
  }
  const onPointerUp = () => {
    drag.current = null
    picking.current = null
  }

  // Dragging the edge of a header: the size follows the pointer locally, and is written once on release.
  const startResize = (axis: Axis) => (i: number, e: PointerEvent) => {
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture?.(e.pointerId)
    const along = (ev: { clientX: number; clientY: number }) => (axis === "cols" ? ev.clientX : ev.clientY)
    const [start, before] = [along(e), axis === "cols" ? columns.size(i) : lines.size(map.of(i))]
    let last = before
    const move = (ev: globalThis.PointerEvent) => {
      last = (axis === "cols" ? clampWidth : clampHeight)(before + along(ev) - start)
      setDraft({ axis, size: { i, px: last } })
    }
    const done = (ev: globalThis.PointerEvent) => {
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", done)
      el.removeEventListener("pointercancel", done)
      setDraft(null)
      if (ev.type === "pointerup" && last !== before) (axis === "cols" ? sheet.setWidth : sheet.setHeight)(i, last)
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
    const target: Target = hit.zone === "column" ? { kind: "column", c: hit.c } : hit.zone === "row" ? { kind: "row", r: hit.r } : inside ? { kind: "cell" } : { kind: "cell", at: { r: hit.r, c: hit.c } }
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
    const [x, y] = [box.left + HEAD_W + columns.pos(sel.focus.c + 1) - (sel.focus.c < fc ? 0 : scroll.left), box.top + HEAD_H + lines.pos(d + 1) - (d < fr ? 0 : scroll.top)]
    onMenu({ x: Math.min(x, box.right - 8), y: Math.min(y, box.bottom - 8) }, { kind: "cell" })
  }

  const row = (d: number, start: number, end: number) => (
    <CellRow key={d} model={model} tab={tab} r={map.at(d)} d={d} top={lines.pos(d)} height={lines.size(d)} cols={columns} start={start} end={end} width={columns.total} revision={model.revision} uid={uid} fr={fr} fc={fc} finds={finds} />
  )
  /** The rows [r0, r1) of columns [c0, c1) for a frozen pane; `skip` rows at the top belong to the pane above. */
  const pane = (r0: number, r1: number, c0: number, c1: number, skip = 0) =>
    Array.from({ length: Math.max(0, r1 - Math.max(r0, skip)) }, (_, i) => row(Math.max(r0, skip) + i, c0, c1))
  // Comment marks follow their cell to its place on screen; one on a hidden row is not drawn.
  const placed = useMemo(() => (map.changed || sheet.cols.changed ? marks.flatMap((k) => (map.of(k.r) >= 0 && sheet.cols.of(k.c) >= 0 ? [{ ...k, r: map.of(k.r) }] : [])) : marks), [marks, map, sheet.cols])
  const layered = marksByPane(placed, fr, fc, rowSpan, colSpan)
  const rowsToDraw = Array.from({ length: rowSpan.end - rowSpan.start }, (_, i) => rowSpan.start + i)
  // The cells the formula being typed names on this tab.
  const refs = useMemo(() => refsOf(editing?.draft ?? "").filter((ref) => (ref.tab === undefined || ref.tab.toLowerCase() === tab.name.toLowerCase()) && ref.rect.r2 < rows && ref.rect.c2 < colCount), [editing?.draft, tab.name, rows, colCount])
  const focusAt = map.of(sel.focus.r) >= 0 && sheet.cols.of(sel.focus.c) >= 0 ? { r: map.of(sel.focus.r), c: sel.focus.c } : null
  const show = (axis: Axis) => (i: number) => {
    const block = hiddenAround(tab, axis, i - 1, i - 1)
    if (block) sheet.structure([{ op: "unhide", tab: tab.name, axis, ...block }])
  }
  const openList = () => {
    if (readOnly || !model.optionsAt(tab, sel.focus.r, sel.focus.c)) return false
    setListFor(grid.current?.querySelector(`[id="${CSS.escape(cellId(uid, sel.focus.r, sel.focus.c))}"]`) ?? null)
    return true
  }
  const headers = (axis: Axis) => ({ tab, editable: !readOnly, onResize: startResize(axis), onReset: (i: number) => (axis === "cols" ? sheet.setWidth : sheet.setHeight)(i, null), onShow: show(axis) })
  return (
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
      onKeyDown={(e) => gridKeyDown(e, { sheet, page, reveal, openMenu: openMenuAtFocus, openFilter: (c) => (reveal({ r: sel.focus.r, c }), sheet.openFilter(c)), openList })}
      onCopy={(e) => clipboardEvent(e, sheet)}
      onCut={(e) => clipboardEvent(e, sheet)}
      onPaste={(e) => clipboardEvent(e, sheet)}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the grid around it takes every key */}
      <div ref={scroller} data-part="scroller" className="absolute inset-0 overflow-auto overscroll-contain" onScroll={onScroll} onMouseDown={(e) => picking.current && e.preventDefault()} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onContextMenu={onContextMenu} onClick={onClick} onDoubleClick={onDoubleClick}>
        <div className="relative" style={{ width: HEAD_W + columns.total, height: HEAD_H + lines.total + (readOnly ? 0 : FOOTER + DOCK_ROOM) }}>
          <ColumnHeaders span={colSpan} rect={rect} cols={columns} frozen={fc} {...headers("cols")} filter={(c) => <ColumnFilter sheet={sheet} c={c} open={sheet.filtering === c} onOpenChange={(open) => sheet.openFilter(open ? c : null)} />} />
          <RowHeaders span={rowSpan} rect={rect} rows={map} track={lines} frozen={fr} {...headers("rows")} />
          <div className="absolute z-1" style={{ left: HEAD_W, top: HEAD_H, width: columns.total, height: lines.total }}>
            {fr > 0 && <Pane edge="rows" top={HEAD_H}>{pane(0, fr, Math.max(colSpan.start, fc), colSpan.end)}<CommentLayer marks={layered.rows} at={places} onOpen={onMark} /></Pane>}
            {fc > 0 && <Pane edge="cols" left={HEAD_W}>{pane(rowSpan.start, rowSpan.end, 0, fc, fr)}<CommentLayer marks={layered.cols} at={places} onOpen={onMark} /></Pane>}
            {fr > 0 && fc > 0 && <Pane edge="corner" top={HEAD_H} left={HEAD_W}>{pane(0, fr, 0, fc)}<CommentLayer marks={layered.corner} at={places} onOpen={onMark} /></Pane>}
            {rowsToDraw.filter((r) => r >= fr).map((r) => row(r, Math.max(colSpan.start, fc), colSpan.end))}
            <CommentLayer marks={layered.body} at={places} onOpen={onMark} />
            <RemoteLayer remote={remote} at={places} rows={map} />
            <ReferenceLayer refs={refs} rows={map} at={places} />
            <SelectionLayer at={places} boxes={map.boxes(rect)} focus={focusAt} fillTo={fillTo ? map.boxes(fillTo) : []} canFill={!readOnly && !editing && !sheet.view.active} onFillStart={startFill} />
            {editing && <CellEditor at={{ r: Math.max(0, map.of(sel.focus.r)), c: sel.focus.c }} places={places} editing={editing} onChange={sheet.setDraft} onKey={(e) => editKeyDown(e, sheet, () => grid.current?.focus({ preventScroll: true }))} grab={(el) => el.focus({ preventScroll: true })} />}
          </div>
          {!readOnly && (
            <button type="button" data-sheet-hook="more" className="absolute h-(--control-h-sm) cursor-default rounded-control bg-control px-3 text-small text-fg-secondary hover:bg-(--color-bg-control-hover)" style={{ left: HEAD_W, top: HEAD_H + lines.total + 12 }} onClick={sheet.growRows}>
              {m("addRows")}
            </button>
          )}
        </div>
      </div>
      {listFor && <OptionList sheet={sheet} anchor={listFor} onClose={() => setListFor(null)} />}
    </div>
  )
}


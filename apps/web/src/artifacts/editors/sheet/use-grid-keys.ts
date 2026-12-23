// The grid's keyboard: movement keys by a table (selection.ts), editing keys by another. Nothing here touches the DOM
// except what a key needs to say (preventDefault) and the clipboard events' data.
import type { ClipboardEvent, KeyboardEvent } from "react"
import { ACTIONS } from "./actions"
import { chordAction } from "./style-keys"
import { advance, everything, navigate, wholeCols, wholeRows } from "./selection"
import { moveOnScreen } from "./row-map"
import type { Sheet } from "./use-sheet"

export interface KeyHost {
  readonly sheet: Sheet
  /** Rows that fit on screen (for Page Up and Page Down). */
  readonly page: number
  reveal(pos: { r: number; c: number }): void
  openMenu(): void
  /** Opens the filter menu of a column (Alt+Down on the column of the cell). */
  openFilter(c: number): void
  /** Opens the options of the active cell. False when it is not a dropdown. */
  openList(): boolean
}

type Handler = (e: KeyboardEvent, h: KeyHost) => void

const MOVES = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]

// With Ctrl or Cmd held: a letter does one thing each.
const COMMANDS: Readonly<Record<string, Handler>> = {
  z: (e, { sheet }) => (e.shiftKey ? sheet.model.redo() : sheet.model.undo()),
  y: (_e, { sheet }) => sheet.model.redo(),
  a: (_e, { sheet }) => sheet.select(everything(sheet.dims())),
  d: (_e, { sheet }) => sheet.fill({ ...sheet.rect, r2: sheet.rect.r1 }, sheet.rect),
  r: (_e, { sheet }) => sheet.fill({ ...sheet.rect, c2: sheet.rect.c1 }, sheet.rect),
  " ": (_e, { sheet }) => sheet.select(wholeCols(sheet.rect.c1, sheet.rect.c2, sheet.dims()))
}

/** With Ctrl or Cmd and Alt, on whole rows or columns, by the physical key (Alt changes what it types). */
const ON_BLOCKS: Readonly<Record<string, { readonly rows: string; readonly cols: string }>> = {
  Equal: { rows: "row-above", cols: "col-left" },
  Minus: { rows: "row-delete", cols: "col-delete" },
  Digit0: { rows: "row-hide", cols: "col-hide" }
}
function blockKey(e: KeyboardEvent, sheet: Sheet): boolean {
  const actions = ON_BLOCKS[e.code]
  const { rect } = sheet
  const dims = sheet.dims()
  const cols = rect.r1 === 0 && rect.r2 === dims.rows - 1
  const rows = rect.c1 === 0 && rect.c2 === dims.cols - 1
  if (!actions || cols === rows) return false // not whole rows or columns, or the whole sheet
  void ACTIONS[cols ? actions.cols : actions.rows]?.(sheet, cols ? { kind: "column", c: rect.c1 } : { kind: "row", r: rect.r1 })
  return true
}

// Plain keys that are not movement.
const KEYS: Readonly<Record<string, Handler>> = {
  Enter: (_e, h) => void (h.openList() || h.sheet.startEdit()),
  " ": (_e, { sheet }) => (sheet.model.view(sheet.tab, sheet.sel.focus.r, sheet.sel.focus.c)?.checked !== undefined ? sheet.toggleCheck() : sheet.startEdit(" ")),
  F2: (_e, { sheet }) => sheet.startEdit(),
  Delete: (_e, { sheet }) => sheet.clear(),
  Backspace: (_e, { sheet }) => sheet.clear(),
  ContextMenu: (_e, h) => h.openMenu(),
  Tab: (e, { sheet, reveal }) => {
    const next = moveOnScreen(sheet.rows, sheet.sel, sheet.cols, (s, d) => advance(s, "Tab", e.shiftKey, d))
    sheet.select(next)
    reveal(next.focus)
  }
}

export function gridKeyDown(e: KeyboardEvent, h: KeyHost) {
  if (e.target instanceof HTMLInputElement) return // an input handles its own keys
  const { sheet } = h
  const mod = e.ctrlKey || e.metaKey
  if (mod && e.altKey && blockKey(e, sheet)) return e.preventDefault()
  if (mod && !MOVES.includes(e.key)) {
    const style = chordAction(e)
    if (style) {
      e.preventDefault()
      void ACTIONS[style]?.(sheet, { kind: "cell" })
      return
    }
    const run = COMMANDS[e.key.toLowerCase()]
    if (run) {
      e.preventDefault()
      run(e, h)
    }
    return
  }
  if (e.shiftKey && e.key === " ") {
    e.preventDefault()
    sheet.select(wholeRows(sheet.rect.r1, sheet.rect.r2, sheet.dims()))
    return
  }
  if (e.shiftKey && e.key === "F10") return h.openMenu()
  if (e.altKey && e.key === "ArrowDown") {
    e.preventDefault()
    return void (h.openList() || h.openFilter(sheet.sel.focus.c))
  }
  // Movement runs on the rows that show (a filter hides rows, a sort moves them) and comes back as real rows.
  if (MOVES.includes(e.key)) {
    const moved = moveOnScreen(sheet.rows, sheet.sel, sheet.cols, (s, d) => navigate(s, e.key, { shift: e.shiftKey, ctrl: mod }, d, h.page, (p) => sheet.model.isEmpty(sheet.tab, sheet.rows.at(p.r), sheet.cols.at(p.c)))!)
    e.preventDefault()
    sheet.select(moved)
    h.reveal(moved.focus)
    return
  }
  const run = KEYS[e.key]
  if (run) {
    e.preventDefault()
    run(e, h)
  } else if (e.key.length === 1 && !e.altKey) {
    e.preventDefault()
    sheet.startEdit(e.key) // typing over a cell replaces what it holds
  }
}

/** Keys inside the cell editor and the formula bar: Enter and Tab write and move, Escape gives the cell back unchanged. */
export function editKeyDown(e: KeyboardEvent, sheet: Sheet, leave: () => void) {
  if (e.key === "Enter" || e.key === "Tab") {
    e.preventDefault()
    if (sheet.commit({ key: e.key, shift: e.shiftKey })) leave()
  } else if (e.key === "Escape") {
    e.preventDefault()
    sheet.cancel()
    leave()
  }
}

export function clipboardEvent(e: ClipboardEvent, sheet: Sheet) {
  if (e.target instanceof HTMLInputElement) return // text editing inside an input is the browser's
  e.preventDefault()
  if (e.type === "paste") sheet.paste(e.clipboardData.getData("text/plain"))
  else e.clipboardData.setData("text/plain", sheet.copy(e.type === "cut"))
}


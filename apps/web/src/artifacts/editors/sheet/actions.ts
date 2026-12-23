// What a menu entry or a toolbar button does, by id: one table of small functions over the editor's `Sheet`, never a chain
// on the id. A row or column menu first selects what it was opened on (`aim`), so an action only reads the selection.
import { a1Of, LIMITS, type Axis, type Format } from "@zorel/sheet-core"
import { hiddenAround, isHidden, nextShown } from "./axis"
import { m } from "./messages"
import type { Rect } from "./model"
import { rectOf, wholeCols, wholeRows, type Sel } from "./selection"
import { toggled, type Flag } from "./style-edits"
import type { Sheet, Target } from "./use-sheet"

export type Action = (sheet: Sheet, target: Target) => void | Promise<void>

/** The selection an action works on: a header outside the selection becomes the selection. */
export function aim(sheet: Sheet, target: Target): Sel {
  const d = sheet.dims()
  const r = sheet.rect
  if (target.kind === "row") return target.r >= r.r1 && target.r <= r.r2 && r.c1 === 0 && r.c2 === d.cols - 1 ? sheet.sel : wholeRows(target.r, target.r, d)
  if (target.kind === "column") return target.c >= r.c1 && target.c <= r.c2 && r.r1 === 0 && r.r2 === d.rows - 1 ? sheet.sel : wholeCols(target.c, target.c, d)
  return sheet.sel
}

const rowsOf = (s: Sel) => ({ at: rectOf(s).r1 + 1, count: rectOf(s).r2 - rectOf(s).r1 + 1 })
/** The rows a row action works on: only the ones a filter lets through (one it hides in between is never inserted next to or deleted), last first so indexes stay valid. */
const shownRows = (sheet: Sheet, s: Sel) => (sheet.view.active ? sheet.rows.runs(rectOf(s).r1, rectOf(s).r2) : [[rectOf(s).r1, rectOf(s).r2] as const]).map(([r1, r2]) => ({ at: r1 + 1, count: r2 - r1 + 1 })).reverse()
const colsOf = (s: Sel) => ({ at: rectOf(s).c1 + 1, count: rectOf(s).c2 - rectOf(s).c1 + 1 })
const tabRef = (name: string) => `'${name.replaceAll("'", "''")}'`
/** A rectangle of the active tab as an op names it. */
export const rangeOf = (sheet: Sheet, r: Rect) => `${tabRef(sheet.tab.name)}!${a1Of(r.r1, r.c1)}:${a1Of(r.r2, r.c2)}`
/** The selection as an op takes it: whole, or with a filter on, the runs of rows it lets through. */
export const rangesOf = (sheet: Sheet): string[] => (sheet.view.active ? sheet.rows.runs(sheet.rect.r1, sheet.rect.r2).map(([r1, r2]) => ({ ...sheet.rect, r1, r2 })) : [sheet.rect]).map((r) => rangeOf(sheet, r))

const blockOf = (sheet: Sheet, target: Target, axis: Axis) => (axis === "rows" ? rowsOf : colsOf)(aim(sheet, target))
const axisOp = (axis: Axis, run: (sheet: Sheet, block: { at: number; count: number }) => void): Action => (sheet, target) => run(sheet, blockOf(sheet, target, axis))

const hide = (axis: Axis) =>
  axisOp(axis, (sheet, { at, count }) => {
    const left = sheet.tab[axis].some((_, i) => (i < at - 1 || i >= at - 1 + count) && !isHidden(sheet.tab, axis, i))
    if (left) sheet.structure([{ op: "hide", tab: sheet.tab.name, axis, at, count }])
    else sheet.fail(m("hideAll"))
  })
const unhide = (axis: Axis) =>
  axisOp(axis, (sheet, { at, count }) => {
    const block = hiddenAround(sheet.tab, axis, at - 1, at + count - 2)
    if (block) sheet.structure([{ op: "unhide", tab: sheet.tab.name, axis, ...block }])
  })
/** The block goes past the next one that shows, and stays selected. */
const move = (axis: Axis, step: 1 | -1) =>
  axisOp(axis, (sheet, { at, count }) => {
    if (axis === "rows" && sheet.view.active) return sheet.fail(m("viewBusy")) // the next row on screen is not the next row of the sheet
    const next = nextShown(sheet.tab, axis, step > 0 ? at + count - 2 : at - 1, step)
    if (next < 0) return
    sheet.structure([{ op: "move", tab: sheet.tab.name, axis, at, count, to: step > 0 ? next + 2 : next + 1 }])
    const start = step > 0 ? next - count + 1 : next
    sheet.select((axis === "rows" ? wholeRows : wholeCols)(start, start + count - 1, sheet.dims()))
  })
const size = (axis: Axis) => axisOp(axis, (sheet, block) => sheet.openDialog({ kind: "size", axis, ...block }))

const clipboard = {
  write: (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined),
  read: () => navigator.clipboard?.readText().catch(() => "") ?? Promise.resolve("")
}

/** Sort the rows of the selection (a whole column header sorts every row) by the target's column. */
const sort = (order: "asc" | "desc"): Action => (sheet, target) => {
  const sel = aim(sheet, target)
  const r = rectOf(sel)
  const whole = target.kind === "column"
  const col = whole ? target.c : sel.focus.c
  const range = rangeOf(sheet, { ...r, ...(whole ? { r1: 0, r2: sheet.tab.rows.length - 1 } : {}) })
  sheet.structure([{ op: "sort", range, by: col - r.c1 + 1, order }])
}

const flag = (f: Flag): Action => (sheet) => sheet.setStyle(toggled(sheet.style, f))
const align = (al: "left" | "center" | "right"): Action => (sheet) => sheet.setStyle({ al })

const FORMATS: ReadonlyArray<readonly [string, Format]> = [["format-general", "general"], ["format-number", "number"], ["format-currency", "currency"], ["format-percent", "percent"], ["format-date", "date"], ["format-text", "text"]]

export const ACTIONS: Readonly<Record<string, Action>> = {
  copy: (sheet, target) => clipboard.write(sheet.copy(false, rectOf(aim(sheet, target)))),
  cut: (sheet, target) => clipboard.write(sheet.copy(true, rectOf(aim(sheet, target)))),
  paste: async (sheet, target) => sheet.paste(await clipboard.read(), rectOf(aim(sheet, target))),
  clear: (sheet, target) => sheet.clear(rectOf(aim(sheet, target))),
  "row-above": (sheet, target) => {
    const runs = shownRows(sheet, aim(sheet, target))
    const count = runs.reduce((n, run) => n + run.count, 0)
    if (count) sheet.structure([{ op: "insert_rows", tab: sheet.tab.name, at: runs.at(-1)!.at, count }])
  },
  "row-below": (sheet, target) => {
    const runs = shownRows(sheet, aim(sheet, target))
    const [last] = runs
    const count = runs.reduce((n, run) => n + run.count, 0)
    if (last) sheet.structure([{ op: "insert_rows", tab: sheet.tab.name, at: last.at + last.count, count }])
  },
  "row-delete": (sheet, target) => sheet.structure(shownRows(sheet, aim(sheet, target)).map((run) => ({ op: "delete_rows" as const, tab: sheet.tab.name, ...run }))),
  "col-left": (sheet, target) => sheet.structure([{ op: "insert_cols", tab: sheet.tab.name, ...colsOf(aim(sheet, target)) }]),
  "col-right": (sheet, target) => {
    const { at, count } = colsOf(aim(sheet, target))
    sheet.structure([{ op: "insert_cols", tab: sheet.tab.name, at: at + count, count }])
  },
  "col-delete": (sheet, target) => sheet.structure([{ op: "delete_cols", tab: sheet.tab.name, ...colsOf(aim(sheet, target)) }]),
  "row-hide": hide("rows"),
  "col-hide": hide("cols"),
  "row-unhide": unhide("rows"),
  "col-unhide": unhide("cols"),
  "row-up": move("rows", -1),
  "row-down": move("rows", 1),
  "col-back": move("cols", -1),
  "col-forward": move("cols", 1),
  "row-size": size("rows"),
  "col-size": size("cols"),
  filter: (sheet, target) => sheet.openFilter(target.kind === "column" ? target.c : sheet.sel.focus.c),
  rules: (sheet, target) => {
    sheet.select(aim(sheet, target))
    sheet.openDialog({ kind: "rules" })
  },
  list: (sheet) => sheet.openDialog({ kind: "list" }),
  checkbox: (sheet) => sheet.structure(rangesOf(sheet).map((range) => ({ op: "cell_type" as const, range, type: sheet.style.k === "check" ? ("none" as const) : ("checkbox" as const) }))),
  "sort-asc": sort("asc"),
  "sort-desc": sort("desc"),
  "tab-add": (sheet) => {
    const taken = new Set(sheet.model.wb.tabOrder.map((id) => sheet.model.wb.tabs[id]!.name.toLowerCase()))
    let n = taken.size + 1
    while (taken.has(`sheet${n}`)) n++
    if (taken.size < LIMITS.tabs) sheet.structure([{ op: "add_tab", name: `Sheet${n}` }])
  },
  "tab-rename": (sheet, target) => {
    if (target.kind === "tab") sheet.rename(target.id)
  },
  "tab-delete": (sheet, target) => {
    if (target.kind === "tab") sheet.structure([{ op: "delete_tab", tab: sheet.model.wb.tabs[target.id]?.name ?? "" }])
  },
  "freeze-row": (sheet, target) => sheet.freeze({ rows: (target.kind === "row" ? target.r : sheet.sel.focus.r) + 1, cols: sheet.tab.freeze?.cols ?? 0 }),
  "freeze-col": (sheet, target) => sheet.freeze({ rows: sheet.tab.freeze?.rows ?? 0, cols: (target.kind === "column" ? target.c : sheet.sel.focus.c) + 1 }),
  unfreeze: (sheet) => sheet.freeze({ rows: 0, cols: 0 }),
  ...Object.fromEntries(FORMATS.map(([id, format]): [string, Action] => [id, (sheet) => sheet.setFormat(format)])),
  bold: flag("b"),
  italic: flag("i"),
  underline: flag("u"),
  strike: flag("x"),
  wrap: flag("wr"),
  "align-left": align("left"),
  "align-center": align("center"),
  "align-right": align("right"),
  "valign-top": (sheet) => sheet.setStyle({ va: "top" }),
  "valign-middle": (sheet) => sheet.setStyle({ va: null }),
  "valign-bottom": (sheet) => sheet.setStyle({ va: "bottom" }),
  "decimals-less": (sheet) => sheet.decimals(-1),
  "decimals-more": (sheet) => sheet.decimals(1),
  "clear-format": (sheet) => sheet.clearStyle(),
  "col-width-reset": (sheet) => sheet.resetWidths(),
  "filters-clear": (sheet) => sheet.view.clearFilters(),
  comment: (sheet) => sheet.comment(),
  "ask-agent": () => undefined // the shell opens the chat panel from the selection the editor already reports
}

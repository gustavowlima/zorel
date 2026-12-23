// The sheet's context menus as data (plan 3.2), by what is under the pointer: a cell, a column header, a row header or a
// tab. The editor renders them with the shared ContextMenu and runs the chosen id through `ACTIONS` (actions.ts).
import type { MenuEntry } from "@zorel/client"
import type { MenuCtx } from "../../shell/types"
import { keys } from "../../shared/shortcut"
import { m } from "./messages"

const item = (id: string, label: string, extra: { shortcut?: string; danger?: boolean; disabled?: boolean } = {}): MenuEntry => ({ type: "item", id, label, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }
/** `ctx.target` is the cell or header name and, joined with "+", what is so there: "comment" (the person may comment, also on a
 *  read-only grid), "hidden" (hidden rows or columns touch it), "frozen" (the tab has frozen panes). */
const traits = (target: string): ReadonlySet<string> => new Set(target.split("+").slice(1))
const nameOf = (target: string) => target.split("+")[0]!
/** The blocks of a menu, with a line between them. */
const blocks = (...parts: MenuEntry[][]): MenuEntry[] => parts.filter((p) => p.length).flatMap((p, i) => (i ? [SEPARATOR, ...p] : p))

const ask = (): MenuEntry[] => [item("ask-agent", m("askAgent"))]
const comment = ({ target }: MenuCtx): MenuEntry[] => [item("comment", m("commentOn"), { shortcut: keys("Mod+Alt+M"), disabled: !traits(target).has("comment") })]

const clipboard = (readOnly: boolean): MenuEntry[] => [
  item("cut", m("cut"), { shortcut: keys("Mod+X"), disabled: readOnly }),
  item("copy", m("copy"), { shortcut: keys("Mod+C") }),
  item("paste", m("paste"), { shortcut: keys("Mod+V"), disabled: readOnly })
]
// A filter is the person's own view, so it is there for a reader too.
const sorting = (readOnly: boolean): MenuEntry[] => [item("sort-asc", m("sortAsc"), { disabled: readOnly }), item("sort-desc", m("sortDesc"), { disabled: readOnly }), item("filter", m("filterOpen"), { shortcut: keys("Alt+↓") })]
const rowPane = (n: string, readOnly: boolean) => item("freeze-row", m("freezeRow", { n }), { disabled: readOnly })
const colPane = (name: string, readOnly: boolean) => item("freeze-col", m("freezeCol", { name }), { disabled: readOnly })
const unfreeze = ({ target, readOnly }: MenuCtx): MenuEntry[] => (traits(target).has("frozen") ? [item("unfreeze", m("unfreeze"), { disabled: readOnly })] : [])
const insertRows = (readOnly: boolean, shortcut = {}): MenuEntry[] => [item("row-above", m("rowAbove"), { disabled: readOnly, ...shortcut }), item("row-below", m("rowBelow"), { disabled: readOnly })]
const insertCols = (readOnly: boolean, shortcut = {}): MenuEntry[] => [item("col-left", m("colLeft"), { disabled: readOnly, ...shortcut }), item("col-right", m("colRight"), { disabled: readOnly })]
const INSERT = { shortcut: keys("Mod+Alt+=") }
const HIDE = { shortcut: keys("Mod+Alt+0") }
const REMOVE = { shortcut: keys("Mod+Alt+-") }

// A read-only viewer may still copy, filter and ask the agent; nothing that changes the sheet is enabled.
export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = {
  cell: (ctx) => {
    const { readOnly, target } = ctx
    const [, col = "", row = ""] = /^([A-Z]+)(\d+)$/.exec(nameOf(target)) ?? []
    return blocks(
      [...ask(), ...comment(ctx)],
      clipboard(readOnly),
      [...insertRows(readOnly), ...insertCols(readOnly)],
      sorting(readOnly),
      [item("list", m("listOpen"), { disabled: readOnly }), item("checkbox", m("checkbox"), { disabled: readOnly }), item("rules", m("rulesOpen"), { disabled: readOnly })],
      [rowPane(row, readOnly), colPane(col, readOnly), ...unfreeze(ctx)],
      [item("clear", m("clear"), { shortcut: "Del", disabled: readOnly }), item("row-delete", m("rowDelete"), { danger: true, disabled: readOnly }), item("col-delete", m("colDelete"), { danger: true, disabled: readOnly })]
    )
  },
  column: (ctx) => {
    const { readOnly, target } = ctx
    return blocks(
      ask(),
      clipboard(readOnly),
      [...insertCols(readOnly, INSERT), item("col-back", m("colBack"), { disabled: readOnly }), item("col-forward", m("colForward"), { disabled: readOnly })],
      [item("col-hide", m("colHide"), { disabled: readOnly, ...HIDE }), ...(traits(target).has("hidden") ? [item("col-unhide", m("colUnhide"), { disabled: readOnly })] : []), item("col-size", m("colSize"), { disabled: readOnly })],
      sorting(readOnly),
      [colPane(nameOf(target), readOnly), ...unfreeze(ctx), item("rules", m("rulesOpen"), { disabled: readOnly })],
      [item("clear", m("clear"), { disabled: readOnly }), item("col-delete", m("colDelete"), { danger: true, disabled: readOnly, ...REMOVE })]
    )
  },
  row: (ctx) => {
    const { readOnly, target } = ctx
    return blocks(
      ask(),
      clipboard(readOnly),
      [...insertRows(readOnly, INSERT), item("row-up", m("rowUp"), { disabled: readOnly }), item("row-down", m("rowDown"), { disabled: readOnly })],
      [item("row-hide", m("rowHide"), { disabled: readOnly, ...HIDE }), ...(traits(target).has("hidden") ? [item("row-unhide", m("rowUnhide"), { disabled: readOnly })] : []), item("row-size", m("rowSize"), { disabled: readOnly })],
      [rowPane(nameOf(target), readOnly), ...unfreeze(ctx), item("rules", m("rulesOpen"), { disabled: readOnly })],
      [item("clear", m("clear"), { disabled: readOnly }), item("row-delete", m("rowDelete"), { danger: true, disabled: readOnly, ...REMOVE })]
    )
  },
  tab: ({ readOnly }) => [item("tab-rename", m("tabRename"), { disabled: readOnly }), item("tab-add", m("tabAdd"), { disabled: readOnly }), SEPARATOR, item("tab-delete", m("tabDelete"), { danger: true, disabled: readOnly })]
}

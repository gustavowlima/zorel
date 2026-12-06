// The sheet's context menus as data (plan 3.2), by what is under the pointer: a cell, a column header, a row header or a
// tab. The editor renders them with the shared ContextMenu and runs the chosen id through `ACTIONS` (actions.ts).
import type { MenuEntry } from "@zorel/client"
import type { MenuCtx } from "../../shell/types"
import { m } from "./messages"

const item = (id: string, label: string, extra: { shortcut?: string; danger?: boolean; disabled?: boolean } = {}): MenuEntry => ({ type: "item", id, label, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }
const ask = (): MenuEntry[] => [item("ask-agent", m("askAgent"))]

const clipboard = (readOnly: boolean): MenuEntry[] => [
  item("cut", m("cut"), { shortcut: "Ctrl+X", disabled: readOnly }),
  item("copy", m("copy"), { shortcut: "Ctrl+C" }),
  item("paste", m("paste"), { shortcut: "Ctrl+V", disabled: readOnly })
]
const sorting = (readOnly: boolean): MenuEntry[] => [item("sort-asc", m("sortAsc"), { disabled: readOnly }), item("sort-desc", m("sortDesc"), { disabled: readOnly })]

const panes = (readOnly: boolean): MenuEntry[] => [item("freeze-row", m("freezeRow"), { disabled: readOnly }), item("freeze-col", m("freezeCol"), { disabled: readOnly }), item("unfreeze", m("unfreeze"), { disabled: readOnly })]

// A read-only viewer may still copy and ask the agent; nothing that changes the sheet is enabled.
export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = {
  cell: ({ readOnly }) => [...ask(), SEPARATOR, ...clipboard(readOnly), SEPARATOR, ...sorting(readOnly), SEPARATOR, ...panes(readOnly), SEPARATOR, item("clear", m("clear"), { shortcut: "Del", disabled: readOnly })],
  column: ({ readOnly }) => [
    ...ask(), SEPARATOR, ...clipboard(readOnly), SEPARATOR, ...sorting(readOnly), SEPARATOR, ...panes(readOnly), SEPARATOR,
    item("col-left", m("colLeft"), { disabled: readOnly }), item("col-right", m("colRight"), { disabled: readOnly }), item("clear", m("clear"), { disabled: readOnly }),
    item("col-delete", m("colDelete"), { danger: true, disabled: readOnly })
  ],
  row: ({ readOnly }) => [
    ...ask(), SEPARATOR, ...clipboard(readOnly), SEPARATOR, ...panes(readOnly), SEPARATOR,
    item("row-above", m("rowAbove"), { disabled: readOnly }), item("row-below", m("rowBelow"), { disabled: readOnly }), item("clear", m("clear"), { disabled: readOnly }),
    item("row-delete", m("rowDelete"), { danger: true, disabled: readOnly })
  ],
  tab: ({ readOnly }) => [item("tab-rename", m("tabRename"), { disabled: readOnly }), item("tab-add", m("tabAdd"), { disabled: readOnly }), item("tab-delete", m("tabDelete"), { danger: true, disabled: readOnly })]
}

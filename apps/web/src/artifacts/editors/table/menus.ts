// The context menus as data (plan 3.2): a field header (right-click) and a record (right-click on a row, or its "..."). The
// editor draws them through the shell's MenuHost and runs the chosen id through ACTIONS (actions.ts).
import type { MenuEntry } from "@zorel/client"
import type { MenuCtx } from "../../shell/types"
import { m } from "./messages"

const item = (id: string, label: string, extra: { danger?: boolean; disabled?: boolean } = {}): MenuEntry => ({ type: "item", id, label, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }

/** `ctx.target` of a record menu: what the person may do ("comment") and what was under the pointer ("cell"), joined with "+". */
const commentItems = (target: string): MenuEntry[] => {
  const t = new Set(target.split("+"))
  return [item("comment-record", m("commentOnRecord"), { disabled: !t.has("comment") }), ...(t.has("cell") ? [item("comment-cell", m("commentOnCell"), { disabled: !t.has("comment") })] : [])]
}

// A viewer sees the same rows, none enabled: nothing here may change a table that is read-only.
export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = {
  field: ({ readOnly }) => [
    item("edit", m("editField"), { disabled: readOnly }),
    SEPARATOR,
    item("sort-asc", m("sortAsc"), { disabled: readOnly }),
    item("sort-desc", m("sortDesc"), { disabled: readOnly }),
    item("sort-clear", m("sortClear"), { disabled: readOnly }),
    SEPARATOR,
    item("hide", m("hideField"), { disabled: readOnly }),
    SEPARATOR,
    item("field-delete", m("deleteField"), { danger: true, disabled: readOnly })
  ],
  record: ({ readOnly, target }) => [...commentItems(target), SEPARATOR, item("duplicate", m("recordDuplicate"), { disabled: readOnly }), SEPARATOR, item("record-delete", m("recordDelete"), { danger: true, disabled: readOnly })]
}

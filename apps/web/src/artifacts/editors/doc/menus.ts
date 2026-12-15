// The document's context menus as data (plan 3.2), by what is under the pointer. The editor renders them with the shared
// ContextMenu and acts on the chosen id (`ask`, `openLink`, `editLink`, `removeLink`, `imageAlt`, `imageRemove` here; TABLE_COMMANDS for the table; the rest are COMMANDS).
import type { MenuEntry } from "@zorel/client"
import type { MenuCtx } from "../../shell/types"
import { m } from "./messages"
import { chordOf } from "./shortcuts"

const item = (id: string, label: string, extra: { shortcut?: string; danger?: boolean } = {}): MenuEntry => ({ type: "item", id, label, ...(chordOf(id) && { shortcut: chordOf(id) }), ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }
const ask = (): MenuEntry[] => [item("ask", m("askAgent"))]

const FORMAT = (): MenuEntry[] => [
  item("bold", m("bold")),
  item("italic", m("italic")),
  item("underline", m("underline")),
  item("strike", m("strike")),
  item("code", m("code"))
]
const TABLE = (): MenuEntry[] => [
  item("rowBefore", m("rowBefore")),
  item("rowAfter", m("rowAfter")),
  item("colBefore", m("colBefore")),
  item("colAfter", m("colAfter")),
  SEPARATOR,
  item("rowDelete", m("rowDelete"), { danger: true }),
  item("colDelete", m("colDelete"), { danger: true }),
  item("tableDelete", m("tableDelete"), { danger: true })
]
const BLOCKS = (): MenuEntry[] => [
  item("h1", m("h1")),
  item("h2", m("h2")),
  item("h3", m("h3")),
  item("paragraph", m("paragraph")),
  SEPARATOR,
  item("bullets", m("bullets")),
  item("numbers", m("numbers")),
  item("tasks", m("tasks")),
  item("quote", m("quote")),
  item("codeBlock", m("codeBlock")),
  item("wrapDetails", m("detailsWrap"))
]

// Read-only: the person may still ask the agent about the text; nothing that edits is offered.
export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = {
  selection: ({ readOnly }) => (readOnly ? ask() : [...ask(), SEPARATOR, ...FORMAT(), SEPARATOR, item("editLink", m("link"))]),
  block: ({ readOnly }) => (readOnly ? ask() : [...ask(), SEPARATOR, ...BLOCKS()]),
  image: ({ readOnly }) => (readOnly ? ask() : [...ask(), SEPARATOR, item("imageAlt", m("imageEdit")), SEPARATOR, item("imageRemove", m("imageRemove"), { danger: true })]),
  table: ({ readOnly }) => (readOnly ? ask() : [...ask(), SEPARATOR, ...TABLE()]),
  link: ({ readOnly }) => [item("openLink", m("linkOpen")), ...(readOnly ? [] : [item("editLink", m("linkEdit")), SEPARATOR, item("removeLink", m("linkRemove"), { danger: true })])]
}

// The board's context menus as data (plan 2b): pure functions of what is under the pointer. The editor renders them with
// the shared ContextMenu and runs the chosen id through `MENU_ACTIONS`. Destructive rows are last.
import { COLORS } from "@zorel/board-core"
import type { MenuEntry } from "@zorel/client"
import type { MenuCtx } from "../../shell/types"
import { m } from "./messages"

const item = (id: string, label: string, disabled = false, extra: { danger?: boolean; shortcut?: string } = {}): MenuEntry => ({ type: "item", id, label, disabled, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }
const COLOR_IDS = Object.keys(COLORS)

export const element = ({ readOnly }: MenuCtx): MenuEntry[] => [
  item("ask", m("ask")),
  SEPARATOR,
  item("edit", m("edit"), readOnly, { shortcut: "Enter" }),
  item("duplicate", m("duplicate"), readOnly, { shortcut: "⌘D" }),
  item("cut", m("cut"), readOnly, { shortcut: "⌘X" }),
  item("copy", m("copy"), false, { shortcut: "⌘C" }),
  item("paste", m("paste"), readOnly, { shortcut: "⌘V" }),
  item("front", m("front"), readOnly),
  item("back", m("back"), readOnly),
  { type: "section", label: m("color") },
  ...COLOR_IDS.map((c) => item(`color:${c}`, m(`color:${c}` as "color:yellow"), readOnly)),
  SEPARATOR,
  item("delete", m("delete"), readOnly, { danger: true, shortcut: "⌫" })
]

export const background = ({ readOnly }: MenuCtx): MenuEntry[] => [
  item("new:note", m("newNote"), readOnly),
  item("new:text", m("newText"), readOnly),
  item("new:rect", m("newRect"), readOnly),
  item("new:frame", m("newFrame"), readOnly),
  item("new:image", m("newImage"), readOnly),
  item("paste", m("paste"), readOnly, { shortcut: "⌘V" }),
  SEPARATOR,
  item("fit", m("fitAll"), false, { shortcut: "⌘0" })
]

export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = { element, background }

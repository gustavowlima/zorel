// The board's context menus as data (plan 2b): pure functions of what is under the pointer. The editor renders them with
// the shared ContextMenu and runs the chosen id through `MENU_ACTIONS`. Sections follow the whiteboards people know:
// ask and comment, edit and clipboard, order and lock, link and export, delete last (the order every context menu follows). The colour lives in the selection bar, not here.
import type { MenuEntry } from "@zorel/client"
import { type BoardElement, isLocked } from "@zorel/board-core"
import type { MenuCtx } from "../../shell/types"
import type { BoardController } from "./controller"
import { keys } from "../../shared/shortcut"
import { m } from "./messages"

const item = (id: string, label: string, disabled = false, extra: { danger?: boolean; shortcut?: string } = {}): MenuEntry => ({ type: "item", id, label, disabled, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }

/** `ctx.target` is what is under the pointer ("element", "background") joined with "+" to its traits: see `TRAITS`. */
const traits = (target: string): ReadonlySet<string> => new Set(target.split("+"))

type Els = readonly BoardElement[]
/** Trait -> whether it holds for the menu's selection (`els` is empty on the background). One table: a menu row reads a trait, never re-derives it. */
const TRAITS: Readonly<Record<string, (c: BoardController, els: Els) => boolean>> = {
  locked: (_c, els) => els.length > 0 && els.every((e) => e.locked), // the Lock / Unlock row
  frozen: (c, els) => els.length > 0 && els.every((e) => isLocked(e, c.shown)), // locked itself or inside a frame locked "all": nothing may change it
  routed: (_c, els) => els.some((e) => e.via), // a connector with a manual route: "Reset route"
  embed: (_c, els) => els.length > 0 && els.every((e) => e.type === "embed"),
  comment: (c) => c.canComment
}

export const menuTraits = (c: BoardController, target: string): string[] => {
  const els = target === "element" ? c.selectedElements() : []
  return Object.entries(TRAITS).filter(([, holds]) => holds(c, els)).map(([name]) => name)
}

const frozen = (target: string): boolean => traits(target).has("frozen")
/** The row Enter runs: editing the text, or on an embed (no text) opening its source (also read-only) and asking it again now. */
const TEXT_ROWS = (target: string, readOnly: boolean): MenuEntry[] =>
  traits(target).has("embed")
    ? [item("embed-open", m("embedOpen"), false, { shortcut: "Enter" }), item("embed-refresh", m("embedRefresh"))]
    : [item("edit", m("edit"), readOnly || frozen(target), { shortcut: "Enter" })]

export const element = ({ readOnly, target }: MenuCtx): MenuEntry[] => [
  item("ask", m("ask")),
  item("comment", m("commentOn"), !traits(target).has("comment"), { shortcut: keys("Mod+Alt+M") }),
  SEPARATOR,
  ...TEXT_ROWS(target, readOnly),
  ...(traits(target).has("routed") ? [item("route-reset", m("routeReset"), readOnly || frozen(target))] : []),
  item("duplicate", m("duplicate"), readOnly, { shortcut: keys("Mod+D") }),
  item("cut", m("cut"), readOnly || frozen(target), { shortcut: keys("Mod+X") }),
  item("copy", m("copy"), false, { shortcut: keys("Mod+C") }),
  item("paste", m("paste"), readOnly, { shortcut: keys("Mod+V") }),
  SEPARATOR,
  item("front", m("front"), readOnly, { shortcut: "]" }),
  item("back", m("back"), readOnly, { shortcut: "[" }),
  traits(target).has("locked") ? item("unlock", m("unlock"), readOnly, { shortcut: keys("Mod+Shift+L") }) : item("lock", m("lock"), readOnly, { shortcut: keys("Mod+Shift+L") }),
  SEPARATOR,
  item("copy-link", m("copyLink")),
  item("export-png", m("exportPng")),
  item("export-svg", m("exportSvg")),
  SEPARATOR,
  item("delete", m("delete"), readOnly || frozen(target), { danger: true, shortcut: "⌫" })
]

export const background = ({ readOnly, target }: MenuCtx): MenuEntry[] => [
  item("comment-here", m("commentHere"), !traits(target).has("comment")),
  SEPARATOR,
  item("new:note", m("newNote"), readOnly),
  item("new:text", m("newText"), readOnly),
  item("new:rect", m("newRect"), readOnly),
  item("new:frame", m("newFrame"), readOnly),
  item("new:image", m("newImage"), readOnly),
  item("new:embed", m("newEmbed"), readOnly),
  item("paste", m("paste"), readOnly, { shortcut: keys("Mod+V") }),
  SEPARATOR,
  item("unlock-all", m("unlockAll"), readOnly),
  item("fit", m("fitAll"), false, { shortcut: keys("Mod+0") })
]

/** A comment's pin: its thread, not the board. Traits: "resolved", and what this person may do, "resolve" and "delete". */
const pin = ({ target }: MenuCtx): MenuEntry[] => [
  item("pin-open", m("pinOpen")),
  item(traits(target).has("resolved") ? "pin-reopen" : "pin-resolve", m(traits(target).has("resolved") ? "pinReopen" : "pinResolve"), !traits(target).has("resolve")),
  ...(traits(target).has("delete") ? [SEPARATOR, item("pin-delete", m("pinDelete"), false, { danger: true, shortcut: "⌫" })] : [])
]

export const menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>> = { element, background, pin }

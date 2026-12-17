// The pure parts of the page list's UI: the label of a page, the entries of its menu (one table, used by the side panel, the
// compact switcher and the dock), where a dragged row lands, and which heading the reading position is in.
import type { MenuEntry } from "@zorel/client"
import type { PageEntry } from "@zorel/doc-core"
import { reorderKeys } from "@zorel/ui"
import { m } from "../messages"

/** What a page is called: its title, or "Untitled" for a page nobody named. */
export const pageLabel = (page: Pick<PageEntry, "title">): string => page.title || m("pageUntitled")

type Key = Parameters<typeof m>[0]
export interface PageAction {
  readonly id: "rename" | "duplicate" | "delete" | "link"
  readonly label: Key
  /** The key that does it on a focused row. */
  readonly key?: string
  readonly danger?: boolean
  /** Only a person who may edit sees it. */
  readonly edit: boolean
}

/** One row per action: a new action is a new row here and in `usePageActions`. */
export const PAGE_ACTIONS: readonly PageAction[] = [
  { id: "rename", label: "pageRename", key: "F2", edit: true },
  { id: "duplicate", label: "pageDuplicate", edit: true },
  { id: "link", label: "pageCopyLink", edit: false },
  { id: "delete", label: "pageDelete", key: "Delete", danger: true, edit: true }
]
export const ACTION_BY_KEY: Readonly<Record<string, PageAction["id"]>> = Object.fromEntries(PAGE_ACTIONS.flatMap((action) => (action.key ? [[action.key, action.id]] : [])))

/** The menu of a page as data. The last page cannot be deleted; a reader sees only what does not edit. */
export const pageMenu = (opts: { canEdit: boolean; count: number }): MenuEntry[] =>
  PAGE_ACTIONS.filter((action) => opts.canEdit || !action.edit).map((action): MenuEntry => ({
    type: "item",
    id: action.id,
    label: m(action.label),
    ...(action.key && { shortcut: action.key === "Delete" ? "Del" : action.key }),
    ...(action.danger && { danger: true }),
    ...(action.id === "delete" && opts.count <= 1 && { disabled: true })
  }))

/** Where the pages end up (`ids` in the new order) and which index the moved page has in it, for a drop of `moved` on `target`. */
export function dropResult(ids: readonly string[], moved: string, target: string, position: "before" | "after"): { order: string[]; to: number } {
  const order = reorderKeys(ids, [moved], target, position)
  return { order, to: order.indexOf(moved) }
}

/** The half of a row a pointer is on. */
export const halfOf = (y: number, top: number, height: number): "before" | "after" => (y < top + height / 2 ? "before" : "after")

/** The heading the reader is in: the last one whose top is at or above `line`; the first when none is yet. */
export function activeHeading(tops: ReadonlyArray<{ readonly id: string; readonly top: number }>, line: number): string | null {
  let current: string | null = tops[0]?.id ?? null
  for (const each of tops) if (each.top <= line) current = each.id
  return current
}

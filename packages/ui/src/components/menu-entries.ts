// The rows of every menu as data, whatever opens it (a button's `Menu`, the pointer's `ContextMenu`): items, dividers and
// headings. One rule and one icon table, so the same action looks the same and sits in the same place in all of them.
import {
  Archive, Branch, Close, CommentIcon, Copy, Diff, Download, ExternalLink, Eye, EyeOff, FolderOpen, HistoryIcon, Info, Key, Link, Mention, Paperclip, Pencil, Person, Pin, PinOff, Play,
  Plug, Plus, PullRequest, Puzzle, Refresh, TerminalWindow, Trash, Unlink, type ZIcon
} from "@zorel/icons"

export type MenuRule = { readonly type: "separator" } | { readonly type: "section"; readonly label: string }
type Row = { readonly type?: "item"; readonly id: string; readonly danger?: boolean | undefined }

/** The icon of the common actions, by the row's id; an editor's own table (`iconOf`) comes first. */
const ICONS: Readonly<Record<string, ZIcon>> = {
  open: ExternalLink, app: ExternalLink, overview: FolderOpen, reveal: FolderOpen, changes: Diff, chat: CommentIcon, history: HistoryIcon, last: Info,
  new: Plus, add: Plus, edit: Pencil, rename: Pencil, duplicate: Copy, copy: Copy, rel: Copy, link: Link, hook: Link, export: Download, archive: Archive,
  run: Play, test: Play, reconnect: Refresh, disconnect: Unlink, connect: Plug, terminal: TerminalWindow, pr: PullRequest, join: Branch,
  agent: Person, role: Key, attach: Paperclip, call: Mention, skill: Puzzle, pin: Pin, unpin: PinOff, hide: EyeOff, unhide: Eye, close: Close,
  delete: Trash, remove: Trash, forget: Trash, discard: Trash
}
export const actionIcon = (id: string): ZIcon | undefined => ICONS[id]

export const isRow = <T extends Row>(entry: T | MenuRule): entry is T => entry.type === undefined || entry.type === "item"

/** The destructive rows at the end get a divider of their own when the caller drew none. */
export function apart<T extends Row>(entries: readonly (T | MenuRule)[]): readonly (T | MenuRule)[] {
  let at = entries.length
  for (; at > 0; at--) {
    const entry = entries[at - 1]!
    if (!isRow(entry) || !entry.danger) break
  }
  const before = entries[at - 1]
  return at === entries.length || before === undefined || !isRow(before) ? entries : [...entries.slice(0, at), { type: "separator" }, ...entries.slice(at)]
}

/** The entries as groups: a divider or a heading starts a new one. */
export function menuGroups<T extends Row>(entries: readonly (T | MenuRule)[]): { label?: string; rows: T[] }[] {
  const groups: { label?: string; rows: T[] }[] = [{ rows: [] }]
  for (const entry of apart(entries)) {
    if (isRow(entry)) groups.at(-1)!.rows.push(entry)
    else groups.push(entry.type === "section" ? { label: entry.label, rows: [] } : { rows: [] })
  }
  return groups.filter((group) => group.rows.length > 0)
}

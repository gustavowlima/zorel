// Which tabs the side panel offers and how it is sized. Ported from apps/desktop/src/screens/chat/side.rs (Tab, TabContext,
// keyed_width) and kept pure so the rules are tested without a screen.
export type Tab = "changes" | "git" | "files" | "browser" | "terminal" | "worktrees" | "members"

/** The tabs in the order the + menu and the launcher list them. */
export const ALL_TABS: readonly Tab[] = ["changes", "git", "files", "browser", "terminal", "worktrees", "members"]

/** What a tab's offer depends on: a folder, git found there, files an agent edited, a team server. */
export interface TabContext {
  folder: boolean
  repo: boolean
  edited: boolean
  team: boolean
}

const FOLDER_ONLY: ReadonlySet<Tab> = new Set(["files", "git", "terminal"])

/** Folder-only tabs need a folder; Git and Worktrees need git there; Changes needs git or an edit; Members a team server. */
export function offered(tab: Tab, at: TabContext): boolean {
  if (FOLDER_ONLY.has(tab) && !at.folder) return false
  const rule: Record<Tab, boolean> = {
    changes: at.repo || at.edited,
    git: at.repo,
    files: true,
    browser: true,
    terminal: true,
    worktrees: at.repo,
    members: at.team
  }
  return rule[tab]
}

export const MIN_WIDTH = 360
/** What the conversation keeps beside the panel: room for a reply and the message box. */
const CHAT_MIN = 420
export const DEFAULT_WIDTH = 560

/** A panel width after an arrow key: one step wider (left) or narrower (right), within the limits. */
export const keyedWidth = (width: number, step: number, min: number, max: number) => Math.min(Math.max(width + step, min), Math.max(max, min))

/** The widest the panel may be: what leaves the conversation its room, never under the minimum. */
export const sideMax = (room: number) => Math.max(room - CHAT_MIN, MIN_WIDTH)

/** The tab to show after closing `tab` (the one before it, else the first; none when it was the last). */
export function afterClose(tabs: readonly Tab[], tab: Tab): { tabs: Tab[]; current: Tab | undefined } {
  const at = Math.max(0, tabs.indexOf(tab))
  const rest = tabs.filter((each) => each !== tab)
  return { tabs: rest, current: rest[Math.max(0, at - 1)] ?? rest[0] }
}

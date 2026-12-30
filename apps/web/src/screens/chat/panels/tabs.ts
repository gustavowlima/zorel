// Which tabs the side panel offers and how it is sized. Ported from apps/desktop/src/screens/chat/side.rs (Tab, TabContext,
// keyed_width) and kept pure so the rules are tested without a screen.
export type Tab = "steps" | "results" | "files" | "changes" | "browser" | "terminal" | "git" | "worktrees" | "members"

/** The tabs in the order the panel lists them. */
export const ALL_TABS: readonly Tab[] = ["steps", "results", "files", "changes", "browser", "terminal", "git", "worktrees", "members"]

/** The tabs that stand as words in the panel's row; the others are behind "⋯". */
const WORDS: readonly Tab[] = ["steps", "results", "files", "changes", "browser", "terminal"]

/** Which of the offered tabs are words at this width (the one open always is, offered or not), and which go behind "⋯". */
export function tabRow(offeredTabs: readonly Tab[], current: Tab, width: number): { words: Tab[]; rest: Tab[] } {
  const fit = width >= 520 ? WORDS.length : width >= 450 ? 5 : width >= 390 ? 4 : 3
  let words = offeredTabs.filter((tab) => WORDS.includes(tab)).slice(0, fit)
  if (!words.includes(current)) words = [...words.slice(0, fit - 1), current]
  return { words, rest: offeredTabs.filter((tab) => !words.includes(tab)) }
}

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
    steps: true,
    results: true,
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
export const DEFAULT_WIDTH = 460
/** The share of the screen the panel takes for the browser until the person drags it. */
export const BROWSER_SHARE = 0.55

/** A panel width after an arrow key: one step wider (left) or narrower (right), within the limits. */
export const keyedWidth = (width: number, step: number, min: number, max: number) => Math.min(Math.max(width + step, min), Math.max(max, min))

/** The widest the panel may be: what leaves the conversation its room, never under the minimum. */
export const sideMax = (room: number) => Math.max(room - CHAT_MIN, MIN_WIDTH)

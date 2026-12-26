// The chat workspace's memory on this computer (crates/zorel-model/src/workspace.rs; the web kept it in localStorage):
// the side tabs and shells pinned to the chat's title row, and each chat's Terminal layout (which shells share a tab
// and how it splits). Missing or unreadable storage means nothing pinned and no layout.
import { useSyncExternalStore } from "react"
import { readJson, write } from "../../../platform/local-store"
import type { Tab } from "./tabs"

export type Split = "row" | "col"
interface ShellPin {
  session: string
  label: string
}
export interface TabLayout {
  split: Split
  sessions: string[]
}
/** The side panel's tabs a chat was left with. */
export interface SideTabs {
  open: Tab[]
  current: Tab | undefined
}
export interface Workspace {
  sidePins: Tab[]
  shellPins: Record<string, ShellPin[]>
  layouts: Record<string, TabLayout[]>
  sideTabs: Record<string, SideTabs>
}

const KEY = "zorel.workspace"
const empty = (): Workspace => ({ sidePins: [], shellPins: {}, layouts: {}, sideTabs: {} })

// ---------- pure rules (each returns a new value) ----------

export const sidePinned = (w: Workspace, tab: Tab) => w.sidePins.includes(tab)

export const toggleSidePin = (w: Workspace, tab: Tab): Workspace => ({
  ...w,
  sidePins: sidePinned(w, tab) ? w.sidePins.filter((each) => each !== tab) : [...w.sidePins, tab]
})

export const shellPinned = (w: Workspace, chat: string, session: string) => (w.shellPins[chat] ?? []).some((pin) => pin.session === session)

export function toggleShellPin(w: Workspace, chat: string, pin: ShellPin): Workspace {
  const pins = w.shellPins[chat] ?? []
  const next = shellPinned(w, chat, pin.session) ? pins.filter((each) => each.session !== pin.session) : [...pins, pin]
  return withShellPins(w, chat, next)
}

/** A shell that closed leaves the title row. */
export const dropShellPin = (w: Workspace, chat: string, session: string): Workspace =>
  withShellPins(w, chat, (w.shellPins[chat] ?? []).filter((pin) => pin.session !== session))

function withShellPins(w: Workspace, chat: string, pins: ShellPin[]): Workspace {
  const { [chat]: _gone, ...rest } = w.shellPins
  return { ...w, shellPins: pins.length > 0 ? { ...rest, [chat]: pins } : rest } // an empty chat is forgotten
}

/** Remembers the chat's Terminal tabs (an empty list forgets them). */
export function setLayout(w: Workspace, chat: string, tabs: TabLayout[]): Workspace {
  const { [chat]: _gone, ...rest } = w.layouts
  return { ...w, layouts: tabs.length > 0 ? { ...rest, [chat]: tabs } : rest }
}

/** Remembers the side panel's tabs (none open forgets the chat). */
export function setSideTabs(w: Workspace, chat: string, tabs: SideTabs): Workspace {
  const { [chat]: _gone, ...rest } = w.sideTabs
  return { ...w, sideTabs: tabs.open.length > 0 ? { ...rest, [chat]: tabs } : rest }
}

/**
 * The Terminal tabs a chat opens with: the remembered tabs, keeping only the shells the engine still has (each once, in
 * the first tab that names it), then one tab for each shell no remembered tab holds, in the engine's order.
 */
export function restore(saved: readonly TabLayout[], alive: readonly string[]): TabLayout[] {
  const placed = new Set<string>()
  const tabs: TabLayout[] = []
  for (const tab of saved) {
    const sessions = tab.sessions.filter((id) => alive.includes(id) && !placed.has(id))
    for (const id of sessions) placed.add(id)
    if (sessions.length > 0) tabs.push({ split: tab.split, sessions })
  }
  for (const id of alive) if (!placed.has(id)) tabs.push({ split: "row", sessions: [id] })
  return tabs
}

// ---------- storage ----------

function read(): Workspace {
  return { ...empty(), ...readJson<Partial<Workspace>>(KEY, {}) }
}

let current: Workspace | undefined
const listeners = new Set<() => void>()
const snapshot = () => (current ??= read())

/** Changes the memory and writes it; a failed write only costs the pin (the change still shows this session). */
export function updateMemory(change: (w: Workspace) => Workspace) {
  current = change(snapshot())
  write(KEY, JSON.stringify(current))
  for (const listener of listeners) listener()
}

/** Test seam: forget what was read so the next read goes to storage again. */
export const resetMemory = () => {
  current = undefined
  for (const listener of listeners) listener()
}

export function useMemory(): Workspace {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot
  )
}

// The interface preferences the shell remembers on this computer: the lists column's folded state, open projects, closed
// sections, the places' order, and what is pinned or hidden. The GPUI app keeps them in prefs.json; the page keeps them in localStorage.
// HACK: `personName` (the greeting) is a GPUI preference with no home in the engine; it is read here until Settings
// saves it (onboarding/settings slices): the key is `zorel.prefs.personName`.
import { useSyncExternalStore } from "react"
import { readJson, write } from "../platform/local-store"

interface Prefs {
  sidebarFolded: boolean
  collapsedSections: string[]
  expandedProjects: string[]
  places: string[]
  /** Chats and projects kept first in their group. */
  pinned: string[]
  /** Places, chats and projects out of the way, behind "Show more". */
  hidden: string[]
  personName: string
  /** The server version whose notice was dismissed. */
  dismissedServerVersion: string
}

const KEY = "zorel.prefs"
const DEFAULTS: Prefs = { sidebarFolded: false, collapsedSections: [], expandedProjects: [], places: [], pinned: [], hidden: ["nav-routines", "nav-memory", "nav-artifacts"], personName: "", dismissedServerVersion: "" }

const read = (): Prefs => ({ ...DEFAULTS, ...readJson<Partial<Prefs>>(KEY, {}) })

let current = read()
const listeners = new Set<() => void>()

/** Changes the preferences and saves them. */
export function updatePrefs(change: (prefs: Prefs) => Partial<Prefs>) {
  current = { ...current, ...change(current) }
  write(KEY, JSON.stringify(current))
  for (const l of listeners) l()
}

export const getPrefs = () => current

/** Tests start from the defaults (or from a saved copy, read again). */
export function resetPrefs() {
  current = read()
  for (const l of listeners) l()
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current
  )
}

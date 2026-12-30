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
  /** Which defaults `hidden` was saved over (1: before Usage, Settings and the pause were in it). */
  hiddenFrom: number
  personName: string
  /** The server version whose notice was dismissed. */
  dismissedServerVersion: string
}

const KEY = "zorel.prefs"
const DEFAULTS: Prefs = { sidebarFolded: false, collapsedSections: [], expandedProjects: [], places: [], pinned: [], hidden: ["nav-routines", "nav-memory", "nav-settings", "nav-pause"], hiddenFrom: 2, personName: "", dismissedServerVersion: "" }

const OLD_HIDDEN = ["nav-routines", "nav-memory", "nav-artifacts"]
function read(): Prefs {
  const saved = readJson<Partial<Prefs>>(KEY, {})
  if (!saved.hidden || saved.hiddenFrom) return { ...DEFAULTS, ...saved }
  // Whoever never chose their places gets the new ones; a choice stays, and only what is new to the list waits in More.
  const places = saved.hidden.filter((id) => id.startsWith("nav-"))
  const chose = places.length !== OLD_HIDDEN.length || !OLD_HIDDEN.every((id) => places.includes(id))
  return { ...DEFAULTS, ...saved, hidden: [...saved.hidden.filter((id) => chose || id !== "nav-artifacts"), "nav-settings", "nav-pause"], hiddenFrom: DEFAULTS.hiddenFrom }
}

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

// The interface preferences the shell remembers on this computer: the sidebar's folded state, open projects, closed
// sections and the places' order. The GPUI app keeps them in prefs.json; the page keeps them in localStorage.
// HACK: `personName` (the greeting) is a GPUI preference with no home in the engine; it is read here until Settings
// saves it (onboarding/settings slices): the key is `zorel.prefs.personName`.
import { useSyncExternalStore } from "react"
import { readJson, write } from "../platform/local-store"

interface Prefs {
  sidebarFolded: boolean
  collapsedSections: string[]
  expandedProjects: string[]
  places: string[]
  personName: string
  /** Home: the blocks' order, the hidden ones and the person's own one-tap starts. */
  home: { order: string[]; hidden: string[]; shortcuts: { id: string; label: string; text: string }[]; /** The project and the agent a new chat starts with ('' = none). */ project: string; agent: string }
}

const KEY = "zorel.prefs"
const DEFAULTS: Prefs = { sidebarFolded: false, collapsedSections: [], expandedProjects: [], places: [], personName: "", home: { order: [], hidden: [], shortcuts: [], project: "", agent: "" } }

const read = (): Prefs => {
  const saved = readJson<Partial<Prefs>>(KEY, {})
  return { ...DEFAULTS, ...saved, home: { ...DEFAULTS.home, ...saved.home } }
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

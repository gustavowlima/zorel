// The interface preferences the shell remembers on this computer: the sidebar's folded state, open projects, closed
// sections and the places' order. The GPUI app keeps them in prefs.json; the page keeps them in localStorage.
// HACK: `personName` (the greeting) is a GPUI preference with no home in the engine; it is read here until Settings
// saves it (onboarding/settings slices): the key is `zorel.prefs.personName`.
import { useSyncExternalStore } from "react"

interface Prefs {
  sidebarFolded: boolean
  collapsedSections: string[]
  expandedProjects: string[]
  places: string[]
  personName: string
}

const KEY = "zorel.prefs"
const DEFAULTS: Prefs = { sidebarFolded: false, collapsedSections: [], expandedProjects: [], places: [], personName: "" }

const read = (): Prefs => {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") as Partial<Prefs>
    return { ...DEFAULTS, ...saved }
  } catch {
    return DEFAULTS // storage blocked or unreadable: the defaults, nothing saved
  }
}

let current = read()
const listeners = new Set<() => void>()

/** Changes the preferences and saves them. */
export function updatePrefs(change: (prefs: Prefs) => Partial<Prefs>) {
  current = { ...current, ...change(current) }
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(current))
  } catch (error) {
    console.warn("the interface preferences were not saved", error)
  }
  listeners.forEach((l) => l())
}

export const getPrefs = () => current

/** Tests start from the defaults (or from a saved copy, read again). */
export function resetPrefs() {
  current = read()
  listeners.forEach((l) => l())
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

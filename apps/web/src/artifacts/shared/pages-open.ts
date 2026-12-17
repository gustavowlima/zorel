// Whether a document's pages sidebar is open: one choice per person on this computer, shared by the document view (its toggle)
// and the header's "..." menu, so both always agree. A tiny external store for useSyncExternalStore.
import { useSyncExternalStore } from "react"
import { read, write } from "../../platform/local-store"

export const PAGES_OPEN_KEY = "zorel.document.pages.open"
const listeners = new Set<() => void>()

const get = () => read(PAGES_OPEN_KEY) === "1"
export const togglePagesOpen = (): void => {
  write(PAGES_OPEN_KEY, get() ? "0" : "1")
  for (const listener of listeners) listener()
}
export const usePagesOpen = (): boolean =>
  useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), get, () => false)

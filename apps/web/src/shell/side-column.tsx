// The column beside the rail (248px, on the black frame): the shell's own holds projects and channels; a screen with a menu of its
// own (Settings) puts it there with SideColumn.
import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: no column now (a phone), or not mounted yet. */
export const SideColumnSlot = createContext<HTMLElement | null | undefined>(undefined)

/** A screen's menu, in the column beside the rail. Outside a frame it renders in place; on a phone, where there is no column, it renders nothing. */
export function SideColumn({ children }: { children: ReactNode }) {
  const slot = useContext(SideColumnSlot)
  if (slot === undefined) return children
  return slot ? createPortal(children, slot) : null
}

let wanting = 0
const listeners = new Set<() => void>()
const want = (by: number) => {
  wanting += by
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** While `on`, the projects column folds to give the screen its room (the browser beside a chat). The person can still open it. */
export function useRoomForScreen(on: boolean) {
  useEffect(() => {
    if (!on) return
    want(1)
    return () => want(-1)
  }, [on])
}

/** Some screen asks for the column's room now. */
export const useRoomWanted = () => useSyncExternalStore(subscribe, () => wanting > 0)

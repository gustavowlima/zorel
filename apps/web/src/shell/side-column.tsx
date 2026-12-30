// The column beside the rail (248px, on the black frame): the shell's own holds projects and channels; a screen with a menu of its
// own (Settings) puts it there with SideColumn.
import { createContext, type ReactNode, useContext } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: no column now (a phone), or not mounted yet. */
export const SideColumnSlot = createContext<HTMLElement | null | undefined>(undefined)

/** A screen's menu, in the column beside the rail. Outside a frame it renders in place; on a phone, where there is no column, it renders nothing. */
export function SideColumn({ children }: { children: ReactNode }) {
  const slot = useContext(SideColumnSlot)
  if (slot === undefined) return children
  return slot ? createPortal(children, slot) : null
}

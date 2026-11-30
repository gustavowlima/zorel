// The top bar's slot: the frame renders one element beside Back and Forward, and a screen fills it with <TopBar>,
// its title and its actions, through a portal. A screen with no <TopBar> leaves only the arrows. Outside the frame
// (a screen alone in a test) <TopBar> renders in place, so its controls stay reachable.
import { createContext, useContext, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: the frame has not mounted its slot yet. */
export const TopBarSlot = createContext<HTMLElement | null | undefined>(undefined)

export function TopBar({ title, children }: { title: string; children?: ReactNode }) {
  const slot = useContext(TopBarSlot)
  const body = (
    <div className="sh-top">
      <h1 className="sh-top-title">{title}</h1>
      <div className="sh-top-end">{children}</div>
    </div>
  )
  if (slot === undefined) return body
  return slot ? createPortal(body, slot) : null
}

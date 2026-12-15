// Where the find bar of an editor is drawn: in the artifact's header (a slot the shell offers) so the search field stays with the other
// header controls; without a shell around it (a test, an embedded editor) it floats at the top right of the editor as before.
import { createContext, type ReactNode, useContext } from "react"
import { createPortal } from "react-dom"
import "./find.css"

export const FindSlotContext = createContext<HTMLElement | null>(null)

/** True when the bar sits in the header: it is flat there and its replace row drops down as a card. */
export const useFindInHeader = (): boolean => useContext(FindSlotContext) !== null

export function FindPlace({ children }: { children: ReactNode }) {
  const slot = useContext(FindSlotContext)
  return slot ? createPortal(children, slot) : <div className="find-slot">{children}</div>
}

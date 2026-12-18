// The top bar's slot: the frame renders one element beside Back, and a screen fills it with <TopBar>,
// its title and its actions, through a portal. A screen with no <TopBar> leaves only the arrows. Outside the frame
// (a screen alone in a test) <TopBar> renders in place, so its controls stay reachable.
import { cx } from "@zorel/ui"
import { createContext, useContext, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: the frame has not mounted its slot yet. */
export const TopBarSlot = createContext<HTMLElement | null | undefined>(undefined)

/** The bar's row: the content of the frame's top bar, and of the panel bar beside the Artefatos list (same look, same heights). */
export function TopBarRow({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("@container/topbar flex min-w-0 flex-1 items-center gap-2", className)} />
}

/** The actions, pushed to the end of the row. */
export function TopBarEnd({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("ml-auto flex items-center gap-2", className)} />
}

/** `crumbs` replaces the plain title with a breadcrumb the screen builds (the heading is then its own). */
export function TopBar({ title, crumbs, children }: { title: string; crumbs?: ReactNode; children?: ReactNode }) {
  const slot = useContext(TopBarSlot)
  // -top-px, here, in the crumbs and on the sidebar's name: letters sit 1px low in their line, and these share a row with icons.
  const body = (
    <TopBarRow>
      {crumbs ?? <h1 className="relative -top-px m-0 ml-2 truncate text-body font-semibold tracking-[-0.01em] text-fg">{title}</h1>}
      <TopBarEnd>{children}</TopBarEnd>
    </TopBarRow>
  )
  if (slot === undefined) return body
  return slot ? createPortal(body, slot) : null
}

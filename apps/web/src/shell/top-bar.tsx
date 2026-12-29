// The frame provides a slot for each screen's top bar. In standalone views it renders in place.
import { BackButton, cx } from "@zorel/ui"
import { createContext, useContext, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: the frame has not mounted its slot yet. */
export const TopBarSlot = createContext<HTMLElement | null | undefined>(undefined)

/** A tool of the bar that is on (a filter in use, the trash open). */
export const ACTIVE_TOOL = "data-[active]:bg-accent-soft data-[active]:text-accent"

/** Where a page inside a screen (a settings section, a memory view) puts its own controls in the screen's top bar; `over`: a layer at the top of the content card, for what floats over it without moving it (the search). */
export const PageControlsSlot = createContext<{ slot: HTMLElement | null; setSlot: (el: HTMLElement | null) => void; over: HTMLElement | null } | undefined>(undefined)

/** A page's tabs, filters and actions, in the top bar, before the screen's own. In standalone views they render in place. */
export function PageControls({ children }: { children: ReactNode }) {
  const controls = useContext(PageControlsSlot)
  if (controls === undefined) return <TopBarEnd>{children}</TopBarEnd>
  return controls.slot ? createPortal(children, controls.slot) : null
}

/** The bar's row: the content of the frame's top bar, and of the panel bar beside the Artefatos list (same look, same heights). */
export function TopBarRow({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("@container/topbar flex min-w-0 flex-1 items-center gap-2 phone:flex-wrap phone:gap-y-1 phone:py-1.5", className)} />
}

// With little room, a strip of tabs gives way (it scrolls sideways): the title and the buttons keep their size.
const TABS_GIVE_WAY = "has-[.zr-tab-list]:min-w-0 has-[.zr-tab-list]:shrink-[9999] [&_:has(>.zr-tab-list)]:min-w-30 [&_:has(>.zr-tab-list)]:overflow-x-auto [&_:has(>.zr-tab-list)]:rounded-control [&_:has(>.zr-tab-list)]:[scrollbar-width:none]"

// The one solid action stays in sight while the rest of the line scrolls under it.
const MAIN_STAYS = "phone:[&>[data-variant=primary]]:sticky phone:[&>[data-variant=primary]]:right-0 phone:[&>[data-variant=primary]]:z-1 phone:[&>[data-variant=primary]]:ml-auto phone:[&>[data-variant=primary]]:shadow-[-8px_0_0_var(--color-bg-frame)]"

/** The actions, pushed to the end of the row. On a phone, what doesn't fit beside the title takes the next line and scrolls sideways. */
export function TopBarEnd({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("ml-auto flex items-center gap-2 whitespace-nowrap phone:ml-0 phone:max-w-full phone:grow phone:overflow-x-auto phone:[scrollbar-width:none] phone:[&::-webkit-scrollbar]:hidden", TABS_GIVE_WAY, MAIN_STAYS, className)} />
}

/** `crumbs` replaces the plain title with a breadcrumb the screen builds (the heading is then its own). `sub`: a muted line under the title, on a phone only (who is in a chat). */
export function TopBar({ title, sub, crumbs, back, children }: { title: string; sub?: string | undefined; crumbs?: ReactNode; back?: { label: string; onPress: () => void }; children?: ReactNode }) {
  const slot = useContext(TopBarSlot)
  const controls = useContext(PageControlsSlot)
  // -top-px, here, in the crumbs and on the sidebar's name: letters sit 1px low in their line, and these share a row with icons.
  const body = (
    <TopBarRow>
      {/* The bar's sides line up with the page's: the chevron itself, not its button, stands on that edge. */}
      {back && <span className={cx("-ml-1.75 inline-flex flex-none", crumbs !== undefined && "phone:hidden")}><BackButton label={back.label} onPress={back.onPress} /></span>}
      {crumbs ?? (
        <div className="min-w-0 phone:flex-[999_1_6rem]">
          <h1 className={cx("relative -top-px m-0 truncate text-body font-semibold tracking-[-0.01em] text-fg phone:text-lead", !sub && "phone:leading-10")}>{title}</h1>
          {sub && <p className="m-0 hidden truncate text-small leading-small text-fg-muted phone:block">{sub}</p>}
        </div>
      )}
      <TopBarEnd>
        {controls && <div ref={controls.setSlot} className="contents" />}
        {children}
      </TopBarEnd>
    </TopBarRow>
  )
  if (slot === undefined) return body
  return slot ? createPortal(body, slot) : null
}

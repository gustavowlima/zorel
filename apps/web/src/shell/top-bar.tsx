// The frame provides a slot for each screen's top bar. In standalone views it renders in place.
import { BackButton, cx } from "@zorel/ui"
import { createContext, useContext, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** undefined: no frame around; null: the frame has not mounted its slot yet. */
export const TopBarSlot = createContext<HTMLElement | null | undefined>(undefined)

/** Draws into the frame's bar; in place where there is no frame. */
export function TopBarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(TopBarSlot)
  if (slot === undefined) return children
  return slot ? createPortal(children, slot) : null
}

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
  return <div {...props} className={cx("@container/topbar flex min-w-0 flex-1 items-center gap-2 phone:flex-wrap phone:gap-x-1.5 phone:gap-y-2 phone:pt-2 phone:pb-3.5 phone:after:order-4 phone:after:basis-full phone:after:content-['']", className)} />
}

// With little room, a strip of tabs gives way (it scrolls sideways): the title and the buttons keep their size.
const TABS_GIVE_WAY = "has-[.zr-tab-list]:min-w-0 has-[.zr-tab-list]:shrink-[9999] [&_:has(>.zr-tab-list)]:min-w-30 [&_:has(>.zr-tab-list)]:overflow-x-auto [&_:has(>.zr-tab-list)]:[scrollbar-width:none] [&_:has(>.zr-tab-list):not(:last-child)]:mr-3 phone:[&_:has(>.zr-tab-list):not(:last-child)]:mr-0"

// On a desk: where you are, then the tabs beside it (their line lies on the bar's own edge), then the tools at the end. Every control is the small size.
const DESK_LINE = "not-phone:flex-1 not-phone:justify-end not-phone:self-stretch not-phone:[--control-h:var(--control-h-sm)] not-phone:[--field-h:var(--control-h-sm)] not-phone:[--radius-control:8px] not-phone:[&_:has(>.zr-tab-list)]:order-first not-phone:[&_:has(>.zr-tab-list)]:mr-auto! not-phone:[&_:has(>.zr-tab-list)]:pl-5 not-phone:[&_:has(>.zr-tab-list)]:self-stretch not-phone:[&_.zr-tab-list]:h-full not-phone:[&_:is(.zr-tab,.zr-button)]:text-body-sm"

// On a phone the bar has two lines (TopBarRow's ::after breaks them, order 4). Beside the title: the icon buttons, the one solid
// action as a round button (its words stay for a screen reader). Under it: the tabs and the view switches, then the filters. The page's own controls (PageControls, a `contents` slot) follow the same places.
// Tabs that don't fit fade out at the edge, so a cut word reads as "there is more".
const PHONE_LINES = [
  "phone:contents phone:[&_.zr-icon-button>svg]:size-5 phone:*:order-5 phone:[&>.contents>*]:order-6 phone:[&>.zr-icon-button]:order-2 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:order-3 phone:[&>[data-variant=primary]]:order-3",
  "phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:size-10 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:rounded-full phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:bg-control phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:p-0 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:text-[0px] phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:text-fg phone:[:is(&,&>.contents)>[data-variant=primary]>svg]:size-5",
  "phone:[&_:has(>.zr-tab-list)]:flex-1 phone:has-[>.contents_.zr-tab-list]:[&>:has(>.zr-tab-list)]:basis-full",
  "phone:[&_:has(>.zr-tab-list)]:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] phone:[&_.zr-tab-list]:pr-6 phone:[&_.zr-tab-list]:pl-1 phone:[&_.zr-segmented]:ml-1"
].join(" ")

/** The actions, pushed to the end of the row. */
export function TopBarEnd({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("ml-auto flex items-center gap-2 whitespace-nowrap", TABS_GIVE_WAY, DESK_LINE, PHONE_LINES, className)} />
}

/** `crumbs` replaces the plain title with a breadcrumb the screen builds (the heading is then its own). `sub`: a muted line under the title, on a phone only (who is in a chat). */
export function TopBar({ title, sub, crumbs, back, children }: { title: string; sub?: string | undefined; crumbs?: ReactNode; back?: { label: string; onPress: () => void }; children?: ReactNode }) {
  const controls = useContext(PageControlsSlot)
  const place = !back && crumbs === undefined // a place of its own, not a step inside one
  return (
    <TopBarPortal><TopBarRow className={cx("h-(--topbar-h) border-b border-border px-(--page-pad) phone:h-auto phone:border-b-0 phone:px-0", sub && "phone:gap-y-0 phone:py-1.5")}>
      {/* The bar's sides line up with the page's: the chevron itself, not its button, stands on that edge. */}
      {back && crumbs === undefined && <span className="-ml-1.75 inline-flex flex-none phone:-ml-2.5 phone:[&_svg]:size-5.5"><BackButton label={back.label} onPress={back.onPress} /></span>}
      {crumbs ?? (
        <div className="min-w-0 phone:flex-[1_1_6rem]">
          <h1 className={cx("m-0 truncate font-semibold text-fg", "text-lead leading-lead tracking-[-0.01em]", place ? "phone:pl-1 phone:text-headline phone:leading-10 phone:tracking-[-0.03em] phone:@max-[345px]/topbar:text-metric" : cx("phone:text-lead", !sub && "phone:leading-10"))}>{title}</h1>
          {sub && <p className="m-0 hidden truncate text-small leading-small text-fg-muted phone:block">{sub}</p>}
        </div>
      )}
      <TopBarEnd>
        {controls && <div ref={controls.setSlot} className="contents" />}
        {children}
      </TopBarEnd>
    </TopBarRow></TopBarPortal>
  )
}

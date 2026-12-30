// The frame provides a slot for each screen's top bar. In standalone views it renders in place.
import { t } from "@zorel/i18n"
import { BackButton, Button, cx } from "@zorel/ui"
import { createContext, useContext, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { BrandMark } from "./brand-mark"
import { useShell } from "./store"

/** undefined: no frame around; null: the frame has not mounted its slot yet. */
export const TopBarSlot = createContext<HTMLElement | null | undefined>(undefined)

/** On a phone, opens the Zorel menu (the whole navigation); undefined on a wider window, where the sidebar is in sight. */
export const PhoneMenuOpener = createContext<(() => void) | undefined>(undefined)

/** The Zorel mark at a place's top right: opens the menu, with the count of what waits on the person. */
function MarkButton({ onPress }: { onPress: () => void }) {
  const { pending } = useShell()
  return (
    <Button variant="secondary" className="order-4 h-10 min-w-10 flex-none gap-1.5 rounded-full px-2.5" aria-label={pending > 0 ? `${t("nav.label")}, ${t("nav.waitingIn", { count: pending })}` : t("nav.label")} onPress={onPress}>
      <BrandMark className="size-5" />
      {pending > 0 && <span className="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-warning px-1 text-label leading-none font-bold text-eye tabular-nums">{pending}</span>}
    </Button>
  )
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
  return <div {...props} className={cx("@container/topbar flex min-w-0 flex-1 items-center gap-2 phone:flex-wrap phone:gap-x-1.5 phone:gap-y-2 phone:py-2 phone:after:order-4 phone:after:basis-full phone:after:content-['']", className)} />
}

// With little room, a strip of tabs gives way (it scrolls sideways): the title and the buttons keep their size.
const TABS_GIVE_WAY = "has-[.zr-tab-list]:min-w-0 has-[.zr-tab-list]:shrink-[9999] [&_:has(>.zr-tab-list)]:min-w-30 [&_:has(>.zr-tab-list)]:overflow-x-auto [&_:has(>.zr-tab-list)]:rounded-control [&_:has(>.zr-tab-list)]:[scrollbar-width:none]"

// On a phone the bar has two lines (TopBarRow's ::after breaks them, order 4). Beside the title: the icon buttons, the one solid
// action as a round button (its words stay for a screen reader), the Zorel mark. Under it: the tabs and the view switches without
// their tray, then the filters. The page's own controls (PageControls, a `contents` slot) follow the same places.
// Tabs that don't fit fade out at the edge, so a cut word reads as "there is more".
const PHONE_LINES = [
  "phone:contents phone:[&_.zr-icon-button>svg]:size-5 phone:*:order-5 phone:[&>.contents>*]:order-6 phone:[&>.zr-icon-button]:order-2 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:order-3 phone:[&>[data-variant=primary]]:order-3",
  "phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:size-10 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:rounded-full phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:bg-control phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:p-0 phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:text-[0px] phone:[:is(&,&>.contents)>[data-variant=primary]:has(>svg)]:text-fg phone:[:is(&,&>.contents)>[data-variant=primary]>svg]:size-5",
  "phone:[&_:has(>.zr-tab-list)]:flex-1 phone:has-[>.contents_.zr-tab-list]:[&>:has(>.zr-tab-list)]:basis-full phone:[&_:is(.zr-tab-list,.zr-segmented)]:bg-transparent phone:[&_:is(.zr-tab-list,.zr-segmented)]:p-0 phone:[&_:is(.zr-tab-list,.zr-segmented)]:inset-ring-0 phone:[&_:is(.zr-tab,.zr-segment)_.zr-sel]:rounded-full",
  "phone:[&_:has(>.zr-tab-list)]:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] phone:[&_.zr-tab-list]:pr-6"
].join(" ")

/** The actions, pushed to the end of the row. */
export function TopBarEnd({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("ml-auto flex items-center gap-2 whitespace-nowrap", TABS_GIVE_WAY, PHONE_LINES, className)} />
}

/** `crumbs` replaces the plain title with a breadcrumb the screen builds (the heading is then its own). `sub`: a muted line under the title, on a phone only (who is in a chat). */
export function TopBar({ title, sub, crumbs, back, wide, children }: { title: string; sub?: string | undefined; crumbs?: ReactNode; /** The page under it fills the sheet (`Page wide`). */ wide?: boolean; back?: { label: string; onPress: () => void }; children?: ReactNode }) {
  const slot = useContext(TopBarSlot)
  const controls = useContext(PageControlsSlot)
  const openMenu = useContext(PhoneMenuOpener)
  const place = !back && crumbs === undefined // a place of its own, not a step inside one
  const body = (
    <TopBarRow className={cx("px-(--page-pad) phone:px-0", place ? "h-(--place-bar-h) phone:h-auto" : "h-(--topbar-h) phone:h-auto", place && !wide && "mx-auto w-full max-w-(--page-max)")}>
      {/* The bar's sides line up with the page's: the chevron itself, not its button, stands on that edge. */}
      {back && <span className={cx("-ml-1.75 inline-flex flex-none phone:-ml-2.5 phone:[&_svg]:size-5.5", crumbs !== undefined && "phone:hidden")}><BackButton label={back.label} onPress={back.onPress} /></span>}
      {crumbs ?? (
        <div className="min-w-0 phone:flex-[1_1_6rem]">
          <h1 className={cx("m-0 truncate font-semibold text-fg", place ? "text-headline leading-headline tracking-[-0.03em]" : "text-body tracking-[-0.01em]", place ? "phone:pl-1 phone:text-headline phone:leading-10 phone:@max-[345px]/topbar:text-metric" : cx("phone:text-lead", !sub && "phone:leading-10"))}>{title}</h1>
          {sub && <p className="m-0 hidden truncate text-small leading-small text-fg-muted phone:block">{sub}</p>}
        </div>
      )}
      <TopBarEnd>
        {controls && <div ref={controls.setSlot} className="contents" />}
        {children}
      </TopBarEnd>
      {openMenu && place && <MarkButton onPress={openMenu} />}
    </TopBarRow>
  )
  if (slot === undefined) return body
  return slot ? createPortal(body, slot) : null
}

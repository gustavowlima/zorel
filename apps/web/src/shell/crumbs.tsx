// The top bar's breadcrumb, composed by the screen: <Crumbs><Crumbs.Link onPress={back}>Agents</Crumbs.Link><Crumbs.Current>Name</Crumbs.Current></Crumbs>.
// Every part before the last steps back (a link, then its chevron); only the current page is the heading and the pure white one.
import { ChevronLeft, ChevronRight } from "@zorel/icons"
import { cx, dropStyles, type DropState } from "@zorel/ui"
import type { ElementType, HTMLAttributes, ReactNode } from "react"

/** The look of a crumb you can press: as tall as a small control, the heading's own font. Exported for the one that renames in place. */
export const crumbButtonStyles = "inline-flex h-(--control-h-sm) min-w-0 cursor-default items-center rounded-control bg-transparent px-1.5 font-[family-name:inherit] text-[length:inherit] leading-[inherit]"

function Root({ children }: { children: ReactNode }) {
  return <span className="relative -top-px -ml-1.5 flex min-w-0 items-center gap-1 text-lead phone:text-body phone:min-h-10 phone:flex-[999_1_8rem]">{children}</span>
}

/** A step back: a quiet button followed by its separator. `dropProps`: what is dragged can be dropped on it. A phone has room for one step: the nearest, as a chevron. */
function Link({ onPress, dropProps, children }: { onPress: () => void; dropProps?: HTMLAttributes<HTMLElement> & { "data-drop"?: DropState }; children: ReactNode }) {
  return (
    <>
      <button type="button" {...dropProps} className={cx(crumbButtonStyles, dropStyles, "zr-crumb font-medium text-fg-muted hover:bg-hover hover:text-fg phone:h-11 phone:w-9 phone:flex-none phone:justify-center phone:has-[~.zr-crumb]:hidden")} onClick={onPress}><ChevronLeft aria-hidden size={22} className="hidden phone:block" /><span className="truncate phone:sr-only">{children}</span></button>
      <ChevronRight aria-hidden size={14} className="flex-none text-fg-dim select-none phone:hidden" />
    </>
  )
}

/** Where you are: the heading of the screen. Plain text, or anything the screen needs inside it (a rename button). */
function Current({ as: Heading = "h1", className, children }: { as?: ElementType; className?: string; children: ReactNode }) {
  return <Heading className={cx("m-0 min-w-0 truncate text-[length:inherit] font-semibold tracking-[-0.01em] text-fg", className)}>{children}</Heading>
}

export const Crumbs = Object.assign(Root, { Link, Current })

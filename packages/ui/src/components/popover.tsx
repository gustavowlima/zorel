import type { ReactNode, RefObject } from "react"
import { Dialog, DialogTrigger } from "react-aria-components"
import { cx } from "../cx"
import { popoverStyles } from "./looks"
import { PopoverOrSheet } from "./sheet"

/** The padding inside the panel: "form" for fields and text, "menu" for a MenuList (the card's own padding is all it needs). */
const BODY = { form: "gap-2 p-3 [--card-pad:0px]", menu: "" } as const

export interface PopoverProps {
  /** What opens it: a Button. A row that is no button (a treeitem) gives `anchor` instead, and holds `isOpen`. */
  trigger?: ReactNode
  /** The element the panel opens beside, when there is no `trigger`. */
  anchor?: RefObject<HTMLElement | null>
  label: string
  children: ReactNode
  placement?: "top start" | "bottom start" | "bottom end" | "top end" | "right top"
  /** Controlled: the owner can close it (a pick) or learn that it opened. */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Added to the panel, to size it. */
  className?: string
  body?: keyof typeof BODY
}

/** A floating panel opened by `trigger` (a Button), a sheet on a phone: focus moves in, Esc and outside presses close it. */
export function Popover({ trigger, anchor, label, children, placement = "top start", isOpen, onOpenChange, className, body = "form" }: PopoverProps) {
  const own = anchor && { triggerRef: anchor, isOpen: !!isOpen, ...(onOpenChange && { onOpenChange }) }
  const panel = (
    <PopoverOrSheet {...own} className={cx(popoverStyles, "zr-popover-panel min-w-[min(20rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain", className)} placement={placement}>
      <Dialog aria-label={label} className={cx("zr-popover-body flex flex-col outline-none", BODY[body])}>
        {children}
      </Dialog>
    </PopoverOrSheet>
  )
  if (anchor) return panel
  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      {trigger}
      {panel}
    </DialogTrigger>
  )
}

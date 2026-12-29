import type { ReactNode } from "react"
import { Dialog, DialogTrigger } from "react-aria-components"
import { cx } from "../cx"
import { popoverStyles } from "./looks"
import { PopoverOrSheet } from "./sheet"

/** The padding inside the panel: "form" for fields and text, "menu" for a MenuList (the card's own padding is all it needs). */
const BODY = { form: "gap-2 p-3", menu: "" } as const

/** A floating panel opened by `trigger` (a Button), a sheet on a phone: focus moves in, Esc and outside presses close it. */
export function Popover({ trigger, label, children, placement = "top start", isOpen, onOpenChange, className, body = "form" }: { body?: keyof typeof BODY; trigger: ReactNode; label: string; children: ReactNode; placement?: "top start" | "bottom start" | "bottom end" | "top end"; /** Controlled: the owner can close it (a pick) or learn that it opened. */ isOpen?: boolean; onOpenChange?: (open: boolean) => void; /** Added to the panel, to size it. */ className?: string }) {
  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      {trigger}
      <PopoverOrSheet className={cx(popoverStyles, "zr-popover-panel min-w-[min(20rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain", className)} placement={placement}>
        <Dialog aria-label={label} className={cx("zr-popover-body flex flex-col outline-none", BODY[body])}>
          {children}
        </Dialog>
      </PopoverOrSheet>
    </DialogTrigger>
  )
}

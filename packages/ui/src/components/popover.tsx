import type { ReactNode } from "react"
import { Dialog, DialogTrigger, Popover as AriaPopover } from "react-aria-components"

/** A floating panel opened by `trigger` (a Button): focus moves in, Esc and outside presses close it. */
export function Popover({ trigger, label, children, placement = "top start", isOpen, onOpenChange, className }: { trigger: ReactNode; label: string; children: ReactNode; placement?: "top start" | "bottom start" | "bottom end" | "top end"; /** Controlled: the owner can close it (a pick) or learn that it opened. */ isOpen?: boolean; onOpenChange?: (open: boolean) => void; /** Added to the panel, to size it. */ className?: string }) {
  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      {trigger}
      <AriaPopover className={`zr-popover zr-popover-panel${className ? ` ${className}` : ""}`} placement={placement}>
        <Dialog aria-label={label} className="zr-popover-body">
          {children}
        </Dialog>
      </AriaPopover>
    </DialogTrigger>
  )
}

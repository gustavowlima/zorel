// The empty half hour under the pointer in a calendar column: a dashed placeholder with its time. The grid places it (inline `style`, computed at runtime).
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"
import "./motion.css"

export function SlotGhost({ className, ...props }: ComponentProps<"i">) {
  return (
    <i
      aria-hidden
      {...props}
      className={cx(
        "pointer-events-none absolute top-px right-1 left-1 box-border flex h-5 items-center rounded-tag border border-dashed border-accent-line bg-accent-faint px-2 text-label text-accent-text not-italic tabular-nums",
        "animate-[fade-in_var(--dur-fast)_ease-out] transition-transform duration-(--dur-fast) ease-out motion-reduce:animate-none",
        className
      )}
    />
  )
}

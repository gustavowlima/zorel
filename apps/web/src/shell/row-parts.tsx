// The pieces a sidebar row and a palette row share: the title (fades back in when the sidebar unfolds), the text column, the detail line.
import { animates, cx } from "@zorel/ui"
import { motion } from "motion/react"
import type { ComponentProps, ReactNode } from "react"
import type { Slot } from "./use-reorder"

/** The open page's wash: one shared shape (Motion's `layoutId`), so going from a row to another it slides there instead of jumping. */
export function ActiveMarker({ of }: { of: "rail" | "lists" }) {
  return <motion.span layoutId={`${of}-active`} aria-hidden className="absolute inset-0 -z-10 bg-select" style={{ borderRadius: "var(--radius-row)" }} transition={animates() ? { type: "spring", duration: 0.32, bounce: 0 } : { duration: 0 }} />
}

export function RowTitle({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} data-part="title" className={cx("min-w-0 flex-1 animate-[zr-fade_var(--dur)_ease-out] truncate", className)} />
}

/** The title with a detail line under it. */
export function RowText({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("flex min-w-0 flex-1 flex-col", className)} />
}

/** The small line under a title; `tone` colours a waiting or failed chat. */
const TONES = { waiting: "text-warning", failed: "text-danger" } as const
export function RowDetail({ tone, className, ...props }: ComponentProps<"span"> & { tone?: string | undefined }) {
  return <span {...props} data-tone={tone} className={cx("truncate text-small text-fg-muted", tone ? TONES[tone as keyof typeof TONES] : undefined, className)} />
}

const ACTING = "group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100 group-focus-visible/row:opacity-100 group-has-[[aria-expanded=true]]/row:opacity-100 [@media(hover:none)]:opacity-100 group-hover/row:w-auto group-has-[:focus-visible]/row:w-auto group-focus-visible/row:w-auto group-has-[[aria-expanded=true]]/row:w-auto [@media(hover:none)]:w-auto"
const RESTING = "group-hover/row:opacity-0 group-has-[:focus-visible]/row:opacity-0 group-focus-visible/row:opacity-0 group-has-[[aria-expanded=true]]/row:opacity-0 [@media(hover:none)]:opacity-0"

/** The end of a row: what it says at rest (an age, a count), and in the same place, when the row is hovered or focused, its actions.
 *  The actions take no room until they show, so a name is only cut under the pointer. The rest never takes the pointer: faded out (opacity 0) it is painted over the actions, and would take their clicks. */
export function RowEnd({ rest, children }: { rest: ReactNode; children: ReactNode }) {
  return (
    <span className="grid flex-none items-center justify-items-end">
      <span className={cx("pointer-events-none col-start-1 row-start-1 flex items-center pr-2 text-small font-normal text-fg-muted tabular-nums transition-opacity duration-(--dur-fast)", RESTING)}>{rest}</span>
      <span className={cx("col-start-1 row-start-1 flex w-0 items-center overflow-hidden opacity-0 transition-opacity duration-(--dur-fast)", ACTING)}>{children}</span>
    </span>
  )
}

/** The place the dragged row will take: an outline that slides along the list, under the row. */
export function DropSlot({ at }: { at: Slot | undefined }) {
  if (!at) return null
  return <i aria-hidden data-slot className="pointer-events-none absolute rounded-row border border-accent bg-accent-soft transition-[top] duration-200 ease-out motion-reduce:transition-none" style={at} />
}

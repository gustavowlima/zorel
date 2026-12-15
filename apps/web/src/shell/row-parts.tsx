// The pieces a sidebar row and a palette row share: the title (fades back in when the sidebar unfolds), the text column, the detail line.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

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

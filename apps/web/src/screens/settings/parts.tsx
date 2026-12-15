import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

/** Logs a refused or failed call (never swallowed silently): `.catch(logFailure("what"))`. */
export const logFailure = (what: string) => (error: unknown) => console.error(what, error)

/** The monospace of addresses, codes and diffs (no token for it yet). */
export const MONO = "font-[family-name:ui-monospace,monospace]"

const GAPS = { normal: "gap-4.5 pb-6", tight: "gap-2" }

/** A settings section's column of groups (`tight` for a short list of rows with no breathing room under it). */
export function SetStack({ tight, className, ...props }: ComponentProps<"div"> & { tight?: boolean }) {
  return <div {...props} className={cx("flex flex-col", GAPS[tight ? "tight" : "normal"], className)} />
}

const STATUS_TONES = { ok: "text-success", warn: "text-warning" } as const

/** A short status in a row's control: its icon and its word, tinted (never colour alone). */
export function InlineStatus({ tone, className, ...props }: ComponentProps<"span"> & { tone: keyof typeof STATUS_TONES }) {
  return <span {...props} className={cx("inline-flex items-center gap-1 text-small", STATUS_TONES[tone], className)} />
}

/** A small label next to a name ("Unavailable", "Open"). */
export function Tag({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("rounded-tag bg-control px-1.5 text-small", className)} />
}

/** A quiet line of explanation under a title or a list (same look as a SettingRow's hint); `warning` paints it amber. */
export function Hint({ tone, className, ...props }: ComponentProps<"div"> & { tone?: "warning" }) {
  return <div {...props} data-tone={tone} className={cx("max-w-[64ch] text-balance text-small leading-small text-fg-muted", tone === "warning" && "text-warning", className)} />
}

/** A card of rows with a hairline between them (a SettingsGroup's card, for a list that is not a group). */
export function RowCard({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col rounded-card border border-border bg-surface px-5 [&>*+*]:border-t [&>*+*]:border-border", className)} />
}

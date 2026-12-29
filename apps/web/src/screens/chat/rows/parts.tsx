// Looks the timeline rows repeat: the bordered card, the status dot, the code box and the class strings (motion, bare button, link, mono).
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** A row's entrance and the working-text sweep. The keyframes live in chat.css (a keyframe has no utility). */
export const ENTER = "animate-[chat-enter_var(--dur-spring)_var(--ease-spring)] motion-reduce:animate-none"
export const SHIMMER =
  "bg-[linear-gradient(90deg,var(--color-text-muted)_30%,var(--color-text)_50%,var(--color-text-muted)_70%)] bg-size-[300%_100%] bg-position-[100%_0] bg-clip-text text-transparent animate-[chat-shimmer_1.8s_linear_infinite] motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-fg-muted"

/** A button with no chrome: it reads as the text around it. */
export const BARE = "cursor-default bg-transparent p-0 text-left [font-family:inherit] text-[length:inherit] font-[weight:inherit] leading-[inherit]"
/** A small accent text button ("Show all", "See in pending"). */
export const LINK = cx(BARE, "self-start text-small text-accent-text hover:underline")
export const MONO = "[font-family:var(--font-mono,ui-monospace,monospace)]"
/** The copy and info actions of a row: hidden until the pointer or the keyboard is on it (`group/row` on the row).
 *  They sit in the row's own bottom padding (transcript.tsx, 10px), so unseen they don't open a gap between messages.
 *  A phone reserves no room for them: a tap focuses the message and opens the line. */
export const ROW_ACTIONS = "-mb-2.5 flex min-h-(--control-h-xs) items-center gap-1 opacity-0 transition-opacity duration-(--dur-fast) group-hover/row:opacity-100 focus-within:opacity-100 phone:mb-0 phone:h-0 phone:min-h-0 phone:overflow-hidden phone:group-hover/row:h-auto phone:focus-within:h-auto phone:group-focus-within/row:h-auto phone:group-focus-within/row:opacity-100"

/** The bordered rounded box cards under a reply share; `surface` fills it. */
export function RowCard({ as: Tag = "div", surface = false, className, ...props }: { as?: "div" | "section"; surface?: boolean } & ComponentProps<"div">) {
  return <Tag {...props} className={cx("rounded-card border border-border", surface && "bg-surface", className)} />
}

/** A round status dot, in the colour of the text around it unless `className` gives another. */
export function Dot({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-2 rounded-full bg-current", className)} />
}

/** A command, path or output in a box. */
export function CodeBox({ text, tone }: { text: ReactNode; tone?: "muted" }) {
  return (
    <pre data-tone={tone} className={cx("m-0 rounded-block bg-code px-2.5 py-1.5 text-small leading-small text-fg-secondary wrap-anywhere whitespace-pre-wrap data-[tone=muted]:text-fg-muted", MONO)}>
      {text}
    </pre>
  )
}

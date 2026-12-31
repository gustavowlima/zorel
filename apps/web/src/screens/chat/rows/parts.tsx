// Looks the timeline rows repeat: the bordered card, the status dot, the code box and the class strings (motion, bare button, link, mono).
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** A row's entrance and the working-text sweep. The keyframes live in chat.css (a keyframe has no utility). */
export const ENTER = "animate-[chat-enter_var(--dur-spring)_var(--ease-spring)] motion-reduce:animate-none"
/** The line that says what an agent does now: ink, with a dimmer band passing over it (plain ink when motion is reduced). */
export const SHIMMER =
  "bg-[linear-gradient(90deg,var(--color-text)_40%,var(--color-text-dim)_50%,var(--color-text)_60%)] bg-size-[250%_100%] bg-position-[100%_0] bg-clip-text text-transparent animate-[chat-shimmer_2.6s_linear_infinite] motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-fg"

/** A card of something that waits for the person: a thin amber ring, never a coloured fill. */
export const WAIT_CARD = "rounded-card bg-surface inset-ring inset-ring-warning/35"

/** A button with no chrome: it reads as the text around it. */
export const BARE = "cursor-default bg-transparent p-0 text-left [font-family:inherit] text-[length:inherit] font-[weight:inherit] leading-[inherit]"
/** A small accent text button ("Show all", "See in pending"). */
export const LINK = cx(BARE, "self-start text-small text-accent-text hover:underline")
export const MONO = "font-mono"
/** The copy and info actions of a row: hidden until the pointer or the keyboard is on it (`group/row` on the row, which is
 *  `relative`). They hang in the row's bottom padding (transcript.tsx), so unseen they don't open a gap between messages.
 *  A phone reserves no room for them: a tap focuses the message and opens the line. */
export const ROW_ACTIONS = "absolute top-full -left-1 mt-1 flex h-6 items-center gap-1 opacity-0 transition-opacity duration-(--dur-fast) group-hover/row:opacity-100 focus-within:opacity-100 motion-reduce:transition-none phone:static phone:mt-0 phone:h-0 phone:overflow-hidden phone:group-hover/row:h-auto phone:focus-within:h-auto phone:group-focus-within/row:h-auto phone:group-focus-within/row:opacity-100"

/** The one frame of everything a reply holds that is not prose: a table, code, a drawing, what it changed, a task. It takes the whole column. */
export const FRAME = "overflow-hidden rounded-card border border-border bg-surface"
/** The cards under a reply (what it made, the browser it used), side by side in one width. */
export const CARDS = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-3 empty:hidden"
/** A line inside a frame: its icon, what it is, its actions at the end. */
export const FRAME_LINE = "flex min-h-11 items-center gap-2.5 py-1 pr-1.5 pl-5 touch:min-h-13 phone:pl-4"

/** The bordered rounded box cards under a reply share, filled, in the size of the interface (the prose is one step larger). Its sides are 20px, 16 on a phone. */
export function RowCard({ as: Tag = "div", surface = true, className, ...props }: { as?: "div" | "section"; surface?: boolean } & ComponentProps<"div">) {
  return <Tag {...props} className={cx("rounded-card border border-border text-body-sm leading-5", surface && "bg-surface", className)} />
}

/** A round status dot, in the colour of the text around it unless `className` gives another. */
export function Dot({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-2 rounded-full bg-current", className)} />
}

/** A command, path or output, in mono on the inset fill. */
export function CodeBox({ text, tone }: { text: ReactNode; tone?: "muted" }) {
  return (
    <pre data-tone={tone} className={cx("m-0 rounded-control bg-field px-3 py-2.5 text-small leading-5 text-fg wrap-anywhere whitespace-pre-wrap data-[tone=muted]:text-fg-muted", MONO)}>
      {text}
    </pre>
  )
}

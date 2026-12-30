// Looks the chat screen repeats: the small muted icon button (a native button or a React Aria one) and the tone -> text colour table.
import { cx } from "@zorel/ui"

/** The quiet icon button on a row (copy, details, edit): muted at rest, lit on hover, filled while pressed (`aria-pressed`). */
export const chatIconButton = cx(
  "inline-flex h-(--control-h-xs) min-w-(--control-h-xs) cursor-default items-center justify-center rounded-control bg-transparent px-1 text-fg-muted touch:size-11",
  "hover:bg-hover hover:text-fg aria-pressed:bg-control aria-pressed:text-fg"
)

export type Tone = "danger" | "warning" | "success" | "muted" | "dim" | "secondary" | "accent"

/** A text colour by tone (a dictionary, so Tailwind sees every class whole). */
export const TONE: Record<Tone, string> = {
  danger: "text-danger",
  warning: "text-warning",
  success: "text-success",
  muted: "text-fg-muted",
  dim: "text-fg-dim",
  secondary: "text-fg-secondary",
  accent: "text-accent"
}

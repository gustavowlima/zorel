// The text a thread points at, quoted: two lines at most. A button that goes to it, or plain text (a draft, or the target is gone: `tone="warning"`).
import { cx } from "@zorel/ui"
import type { ComponentProps, ElementType } from "react"

const TONES = { accent: "inset-ring-1 inset-ring-border", warning: "inset-ring-1 inset-ring-warning" } as const

export function Quote({ as: Tag = "blockquote", tone = "accent", className, ...props }: { as?: ElementType; tone?: keyof typeof TONES } & ComponentProps<"button">) {
  // A button reacts to the pointer; the other two are plain text.
  const press = Tag === "button" ? "hover:bg-control hover:text-fg" : ""
  return (
    <Tag
      {...props}
      className={cx(
        "m-0 line-clamp-2 block w-fit max-w-full cursor-default overflow-hidden rounded-tag border-0 bg-hover px-2 py-1 text-left font-[family-name:inherit] text-small leading-small text-fg-muted",
        TONES[tone],
        press,
        className
      )}
    />
  )
}

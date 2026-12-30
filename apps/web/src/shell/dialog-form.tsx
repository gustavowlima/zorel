// The shell dialogs' form: a column of groups (label, control, hint), rows that put a field beside a button, and the callout cards.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

function Root({ className, ...props }: ComponentProps<"form">) {
  return <form {...props} className={cx("flex flex-col gap-4", className)} />
}

function Group({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col gap-1.5", className)} />
}

/** A field beside a button: the first child takes the width. */
function Row({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex items-end gap-2 [&>:first-child]:flex-1", className)} />
}

function Head({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex items-center justify-between", className)} />
}

/** A surface card for a message inside a form: `stack` puts the lines in a column (with an action), `row` an icon beside a line. */
const CARD = "rounded-card border border-border bg-surface text-fg-secondary"
function Callout({ layout = "row", className, ...props }: ComponentProps<"div"> & { layout?: "row" | "stack" }) {
  const own = layout === "stack" ? "flex flex-col items-start gap-1.5 p-3.5 text-small [&_button]:mt-1 [&_strong]:font-medium [&_strong]:text-fg" : "flex gap-3 p-3"
  return <div {...props} className={cx(CARD, own, className)} />
}

export const DialogForm = Object.assign(Root, { Group, Row, Head, Callout })

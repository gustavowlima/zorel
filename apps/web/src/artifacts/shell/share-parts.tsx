// The parts of the share and export dialogs and the version footer: a stack of groups, rows (a name and its control) in a card, the error line.
import { cx } from "@zorel/ui"
import type { ComponentProps, ElementType } from "react"

/** The dialog's column. */
export function ShareForm({ as: Tag = "div", className, ...props }: ComponentProps<"div"> & { as?: ElementType }) {
  return <Tag {...props} className={cx("flex flex-col gap-6", className)} />
}

/** A titled group of rows. */
export function ShareGroup({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={cx("flex flex-col gap-2.5", className)} />
}

export function ShareHeading({ className, ...props }: ComponentProps<"h3">) {
  return <h3 {...props} className={cx("m-0 text-label font-medium text-fg-muted", className)} />
}

/** A name on the left, its control on the right. */
export function ShareRow({ as: Tag = "div", className, ...props }: ComponentProps<"div"> & { as?: ElementType }) {
  return <Tag {...props} className={cx("flex min-h-(--control-h) items-center justify-between gap-4 [&_button]:whitespace-nowrap", className)} />
}

/** The row's name (or a person's), cut with an ellipsis. */
export function ShareName({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate phone:whitespace-normal", className)} />
}

/** Rows in a card: a hairline between them, no taller than their content. */
export function ShareCard({ as: Tag = "div", className, ...props }: ComponentProps<"div"> & { as?: ElementType }) {
  return <Tag {...props} className={cx("m-0 flex list-none flex-col rounded-block border border-border bg-surface px-5 py-1.5 phone:px-4 [&>*]:min-h-0 [&>*]:py-2.5 [&>*+*]:border-t [&>*+*]:border-border", className)} />
}

/** Who a row is about: the avatar, the name, and whether it is a person or an agent. */
export function ShareWho({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("flex min-w-0 items-center gap-2", className)} />
}

export function ShareError({ className, ...props }: ComponentProps<"p">) {
  return <p role="alert" {...props} className={cx("m-0 text-small text-danger", className)} />
}

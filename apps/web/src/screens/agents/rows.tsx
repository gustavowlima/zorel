// CARD is a list of rows on a card. A list on a card: List and List.Item (a hairline between items that starts under the text, not under the face, and goes
// away next to a hovered item) over a Row (face or mark, text, tail). Parts of Row: Row.Main (the link or button that opens
// it), Row.Text, Row.Name, Row.Line, Row.Tail.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"
import { Link } from "react-router"

/** The card the rows of a group sit on, a hairline between them. */
export const CARD = "m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-card border border-border bg-surface p-0"

export function List({ className, ...props }: ComponentProps<"ul">) {
  return <ul {...props} className={cx("m-0 flex list-none flex-col overflow-hidden rounded-card border border-border bg-surface p-0", className)} />
}

// The separator is the item's ::before, inset from the text column (16px pad + 28px face + 12px gap) to the row's end.
const SEPARATOR = "not-first:before:pointer-events-none not-first:before:absolute not-first:before:top-0 not-first:before:right-5 not-first:before:left-5 not-first:before:h-px not-first:before:bg-border hover:before:opacity-0 [@media(hover:hover)]:[li:hover+&]:before:opacity-0"

function Item({ className, ...props }: ComponentProps<"li">) {
  return <li {...props} className={cx("relative", SEPARATOR, className)} />
}
List.Item = Item

export function Row({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-h-(--row-h) items-center gap-4 px-5 phone:px-4 [content-visibility:auto] transition-colors duration-(--dur-fast) hover:bg-hover", className)} />
}

type MainProps = { to?: string; onClick?: () => void; "aria-label"?: string; className?: string; children: React.ReactNode }

/** What opens the row: a link with `to`, else a button. `cover` stretches its hit area over the whole row. */
function Main({ to, onClick, className, children, cover, ...rest }: MainProps & { cover?: boolean }) {
  const classes = cx("flex min-w-0 flex-1 items-center gap-3 rounded-item py-1 text-left text-inherit no-underline outline-none", cover && "after:absolute after:inset-0", className)
  return to ? <Link {...rest} to={to} className={classes}>{children}</Link> : <button type="button" {...rest} onClick={onClick} className={cx(classes, "cursor-default")}>{children}</button>
}

function Text({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("flex min-w-0 flex-1 flex-col gap-0.5", className)} />
}

function Name({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate text-body leading-body font-medium", className)} />
}

const LINE_TONE = { muted: "text-fg-muted", warning: "text-warning" } as const
function Line({ tone = "muted", className, ...props }: ComponentProps<"span"> & { tone?: keyof typeof LINE_TONE }) {
  return <span {...props} className={cx("truncate text-small", LINE_TONE[tone], className)} />
}

function Tail({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-none items-center gap-2", className)} />
}

Row.Main = Main
Row.Text = Text
Row.Name = Name
Row.Line = Line
Row.Tail = Tail

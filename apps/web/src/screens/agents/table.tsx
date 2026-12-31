// The agents screens' table: one grid for the header and the rows so the columns line up. Its columns shrink with the
// width of the page it sits in (container queries; Page is the container), and a cell can hide at the narrow steps.
// Parts: Table, Table.Head (the header row), Table.Row, Table.Col (a header cell), Table.Cell.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

/** The column templates per table, wide to narrow (full class strings: Tailwind reads them as written). */
const COLUMNS = {
  runs: "[--cols:minmax(180px,1fr)_minmax(200px,2fr)_250px] @max-[720px]:[--cols:minmax(0,1fr)_230px] phone:[--cols:minmax(0,1fr)_auto]!"
} as const

/** Which narrow step hides a cell: "s" from 720px down. */
const HIDE = { s: "@max-[720px]:hidden" } as const

const ROW = "grid grid-cols-(--cols) items-center gap-x-4 px-5 relative not-first:after:pointer-events-none not-first:after:absolute not-first:after:inset-x-5 phone:not-first:after:inset-x-4 not-first:after:top-0 not-first:after:h-px not-first:after:bg-border phone:px-4 min-h-(--row-h) [content-visibility:auto] transition-colors duration-(--dur-fast) hover:bg-hover"

// biome-ignore-start lint/a11y/useSemanticElements: a CSS-grid table shared by every list (columns come from a custom property and cells hide at narrow widths); native table elements would not take that layout.
// biome-ignore-start lint/a11y/useFocusableInteractive: rows and headers are static; the controls inside the cells are what take focus.
export function Table({ columns, label, children }: { columns: keyof typeof COLUMNS; label: string; children: React.ReactNode }) {
  return <div role="table" aria-label={label} className={cx("overflow-hidden rounded-card border border-border bg-surface", COLUMNS[columns])}>{children}</div>
}

function Head({ className, ...props }: ComponentProps<"div">) {
  return <div role="row" {...props} className={cx(ROW, "min-h-10 text-small text-fg-muted hover:bg-transparent phone:sr-only", className)} />
}

function Row({ className, ...props }: ComponentProps<"div">) {
  return <div role="row" {...props} className={cx(ROW, className)} />
}

type CellProps = ComponentProps<"div"> & { hide?: keyof typeof HIDE; end?: boolean }

function Col({ hide, end, className, ...props }: Omit<ComponentProps<"span">, "ref"> & { hide?: keyof typeof HIDE; end?: boolean }) {
  return <span role="columnheader" {...props} className={cx(hide && HIDE[hide], end && "justify-self-end text-right", className)} />
}

function Cell({ hide, end, className, ...props }: CellProps) {
  return <div role="cell" {...props} className={cx("min-w-0", hide && HIDE[hide], end && "justify-self-end text-right", className)} />
}

// biome-ignore-end lint/a11y/useFocusableInteractive: see the matching start
// biome-ignore-end lint/a11y/useSemanticElements: see the matching start

Table.Head = Head
Table.Row = Row
Table.Col = Col
Table.Cell = Cell

/** A cell of quiet text, kept to one line. */
export const CELL_MUTED = "truncate text-body-sm text-fg-secondary"

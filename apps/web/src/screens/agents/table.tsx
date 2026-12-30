// The agents screens' table: one grid for the header and the rows so the columns line up. Its columns shrink with the
// width of the page it sits in (container queries; Page is the container), and a cell can hide at the narrow steps.
// Parts: Table, Table.Head (the header row), Table.Row, Table.Col (a header cell), Table.Cell.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

/** The column templates per table, wide to narrow (full class strings: Tailwind reads them as written). */
const COLUMNS = {
  agents: "[--cols:minmax(150px,1.2fr)_minmax(130px,1.4fr)_minmax(190px,1.5fr)_minmax(175px,1.3fr)_minmax(120px,1fr)_var(--control-h)] @max-[1000px]:[--cols:minmax(140px,1.3fr)_minmax(90px,1fr)_minmax(150px,1.3fr)_minmax(120px,1fr)_var(--control-h)] @max-[720px]:[--cols:minmax(0,1.4fr)_minmax(0,1fr)_var(--control-h)] phone:[--cols:minmax(0,1fr)_var(--control-h)]!",
  teams: "[--cols:minmax(190px,1.5fr)_minmax(120px,1fr)_minmax(90px,0.8fr)_minmax(190px,1.3fr)_var(--control-h)] @max-[1000px]:[--cols:minmax(170px,1.6fr)_minmax(90px,1fr)_minmax(110px,1fr)_var(--control-h)] @max-[720px]:[--cols:minmax(0,1.4fr)_minmax(0,1fr)_var(--control-h)]",
  runs: "[--cols:minmax(180px,1fr)_minmax(200px,2fr)_250px] @max-[720px]:[--cols:minmax(0,1fr)_230px]"
} as const

/** Which narrow step hides a cell: "m" from 1000px down, "s" from 720px down, "phone" on a phone. */
const HIDE = { m: "@max-[1000px]:hidden", s: "@max-[720px]:hidden", phone: "phone:hidden" } as const

const ROW = "grid grid-cols-(--cols) items-center gap-x-4 border-t border-border px-4 phone:px-0 min-h-(--row-h) [content-visibility:auto] transition-colors duration-(--dur-fast) first:border-t-0 hover:bg-hover"

// biome-ignore-start lint/a11y/useSemanticElements: a CSS-grid table shared by every list (columns come from a custom property and cells hide at narrow widths); native table elements would not take that layout.
// biome-ignore-start lint/a11y/useFocusableInteractive: rows and headers are static; the controls inside the cells are what take focus.
export function Table({ columns, label, children }: { columns: keyof typeof COLUMNS; label: string; children: React.ReactNode }) {
  return <div role="table" aria-label={label} className={cx("overflow-hidden rounded-card border border-border bg-surface phone:rounded-none phone:border-0 phone:bg-transparent", COLUMNS[columns])}>{children}</div>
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

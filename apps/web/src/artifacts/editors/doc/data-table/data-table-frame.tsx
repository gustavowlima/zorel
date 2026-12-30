// The panel a data table lives in (spec 044 data-tables.md "Inline in docs"): its own file so the loading frame can show before
// the table's chunk arrives. Tokens only. The strip inside is 8px in from the edge (the table's toolbar below uses the same inset).
import type { ComponentProps } from "react"
import { cx } from "@zorel/ui"

export function DataTableFrame({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("box-border flex w-full min-w-0 flex-col overflow-hidden rounded-panel border border-border bg-canvas data-[working]:border-accent-line [.ProseMirror-selectednode>&]:outline-2 [.ProseMirror-selectednode>&]:outline-offset-2 [.ProseMirror-selectednode>&]:outline-accent", className)} />
}

/** The frame before the sheet loads: the size the sheet will have, so the box does not move. */
export const DataTableLoading = ({ children }: { children: React.ReactNode }) => (
  <DataTableFrame className="h-102 items-center justify-center">{children}</DataTableFrame>
)

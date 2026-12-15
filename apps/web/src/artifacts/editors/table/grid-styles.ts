// Class strings the header, the rows and the cells share (one place so the gutter column lines up).

/** A cell of the header row. */
export const HEAD_CELL = "relative flex min-w-0 items-center border-r border-border"

/** The row-number column: sticky on the left; the header and the rows add their own background. */
export const GUTTER = "group/gutter sticky left-0 z-2 flex items-center justify-center border-r border-border text-label text-fg-dim tabular-nums select-none has-[[data-cmark]]:justify-start has-[[data-cmark]]:pl-2.5"

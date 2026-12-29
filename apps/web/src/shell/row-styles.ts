// The sidebar's rows: one height, one grid and one look per state, whatever the row is. The glyph sits in a 20px column (`GLYPH`)
// and the words start after it, so places, projects and channels line up. A row is a div that the navigation tree drives
// (use-nav-tree.ts), so its states are data attributes: `data-active` (the open page), `data-lifted` (being dragged). Its parts react
// to the row through the `row` group (hover, focus inside, emphasis).
import { cx } from "@zorel/ui"

const BASE = [
  "group/row relative isolate flex min-h-8 touch:min-h-11 cursor-default items-center gap-2.5 rounded-row pr-0.5 pl-2.5 text-body leading-5 font-medium text-fg-secondary outline-none select-none",
  "transition-[background-color,color] duration-(--dur-fast) motion-reduce:transition-none",
  // Picked up: over the others, opaque, under the pointer (use-reorder.ts moves it).
  "data-[lifted]:z-10 data-[lifted]:cursor-grabbing data-[lifted]:bg-raised data-[lifted]:text-fg data-[lifted]:shadow-float",
  "hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg",
  // Open: twice the wash of a hover (the ActiveMarker, which slides between rows), and no border (a border reads as a button or a field).
  "data-[active]:text-fg"
].join(" ")

const KINDS = {
  // Square in the folded rail.
  place: "group-data-[folded]/side:w-8 group-data-[folded]/side:justify-center group-data-[folded]/side:p-0",
  // Quieter than the places; one with something new, or that waits for you, stands out.
  chat: "py-0.5 font-normal text-fg-muted data-[emphasis]:font-semibold data-[emphasis]:text-fg",
  // The end of a list that has more: a row like the others, quieter.
  more: "text-fg-muted",
  // A heading that folds (a project, Channels): quieter words, and the hover of every row, since it is pressed like them.
  section: "text-small font-semibold text-fg-muted"
} as const

export const rowStyles = ({ kind }: { kind: keyof typeof KINDS }) => cx(BASE, KINDS[kind])

/** The column of a row's icon, chevron or face. */
export const GLYPH = "inline-flex size-5 flex-none items-center justify-center"

// The sidebar's rows, one look per kind. A row is a div that the navigation tree drives (use-nav-tree.ts), so its states are data attributes:
// `data-active` (the open page), `data-lifted` (being dragged). Its parts react to the row through the `row` group (hover, focus inside, emphasis).
import { cx } from "@zorel/ui"

const BASE = [
  "group/row relative flex min-h-(--control-h-sm) cursor-default items-center gap-2 rounded-row px-2.5 text-small leading-small text-fg-secondary outline-none select-none",
  "transition-[background-color,color] duration-(--dur-fast) hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg motion-reduce:transition-none",
  "data-[active]:bg-control data-[active]:text-fg data-[active]:focus-visible:bg-control-active data-[lifted]:opacity-50"
].join(" ")

const KINDS = {
  // Destinations are single-line pills, square in the folded rail.
  place: [
    "h-(--control-h-sm) rounded-control px-3 text-body font-medium",
    "data-[active]:bg-select data-[active]:inset-ring-1 data-[active]:inset-ring-select-line",
    "group-data-[folded]/side:w-(--control-h-sm) group-data-[folded]/side:justify-center group-data-[folded]/side:p-0"
  ].join(" "),
  project: "pr-1 pl-4 font-medium text-fg",
  chat: "pr-1 pl-4 py-0.5 aria-[level=3]:pl-7",
  more: "min-h-(--control-h-xs) pl-11 text-label text-fg-muted aria-[level=3]:pl-14",
  section: "gap-2 pr-0 pl-3 text-small font-semibold tracking-normal text-fg-muted"
} as const

export const rowStyles = ({ kind }: { kind: keyof typeof KINDS }) => cx(BASE, KINDS[kind])

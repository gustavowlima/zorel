// The sidebar's rows, one look per kind. A row is a div that the navigation tree drives (use-nav-tree.ts), so its states are data attributes:
// `data-active` (the open page), `data-lifted` (being dragged). Its parts react to the row through the `row` group (hover, focus inside, emphasis).
import { cx } from "@zorel/ui"

const BASE = [
  "group/row relative flex min-h-(--control-h) cursor-default items-center gap-2.5 rounded-row px-2.5 py-1 text-fg-secondary outline-none select-none",
  "transition-[background-color,color] duration-(--dur-fast) hover:bg-hover hover:text-fg motion-reduce:transition-none",
  "data-[active]:bg-control data-[active]:text-fg data-[lifted]:opacity-50"
].join(" ")

const KINDS = {
  // A place: a 36px pill, 18px icon; the selected one on the selection fill with a hairline ring. Folded, a square holding the icon.
  place: [
    "h-(--nav-h) min-h-0 gap-2.25 rounded-control px-3 text-body font-medium",
    "data-[active]:bg-select data-[active]:inset-ring-1 data-[active]:inset-ring-select-line",
    "group-data-[folded]/side:w-(--control-h) group-data-[folded]/side:justify-center group-data-[folded]/side:p-0"
  ].join(" "),
  // A project: chevron, name in the primary text, its count at the right.
  project: "min-h-(--nav-h) gap-2.25 py-0 pr-1.5 pl-3.5 font-medium text-fg",
  chat: "pl-4",
  more: "pl-11.5 text-small text-fg-muted",
  // Projetos, Canais: a quiet label with a chevron and the + button.
  section: "mt-2.5 min-h-8 py-0 pr-0 pl-2.5 text-body-xs font-medium tracking-normal text-fg-muted"
} as const

export const rowStyles = ({ kind }: { kind: keyof typeof KINDS }) => cx(BASE, KINDS[kind])

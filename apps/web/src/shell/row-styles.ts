// The rows of the rail and of the lists beside it: one look per state, whatever the row is. A row is a div that the navigation tree drives
// (use-nav-tree.ts), so its states are data attributes: `data-active` (the open page), `data-lifted` (being dragged). Its parts react
// to the row through the `row` group (hover, focus inside, emphasis).
import { cx } from "@zorel/ui"

const BASE = [
  "group/row relative isolate flex min-h-8.5 touch:min-h-11 cursor-default items-center gap-2 rounded-row pr-0.5 pl-2.5 text-body-sm leading-5 font-medium text-fg outline-none select-none",
  "transition-[background-color,color] duration-(--dur-fast) motion-reduce:transition-none",
  // Picked up: over the others, opaque, under the pointer (use-reorder.ts moves it).
  "data-[lifted]:z-10 data-[lifted]:cursor-grabbing data-[lifted]:bg-raised data-[lifted]:text-fg data-[lifted]:shadow-float",
  "hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg",
  // Open: twice the wash of a hover (the ActiveMarker, which slides between rows), and no border (a border reads as a button or a field).
  "data-[active]:text-fg"
].join(" ")

const KINDS = {
  // An icon of the rail: a square.
  rail: "size-9 min-h-9 touch:size-11 flex-none justify-center p-0 text-fg-muted",
  project: "",
  // Under its project it steps in. One with something new, or that waits for you, stands out.
  chat: "py-0.5 font-normal text-fg-muted data-[emphasis]:font-medium data-[emphasis]:text-fg data-[inside]:pl-7",
  // The end of a list that has more: a row like the others.
  more: "pl-8.5 font-normal text-fg-muted data-[inside]:pl-13",
  // The title of a list, which folds it: quieter than its rows, whose icons say what they are.
  section: "text-small text-fg-muted"
} as const

export const rowStyles = ({ kind }: { kind: keyof typeof KINDS }) => cx(BASE, KINDS[kind])

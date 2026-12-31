import { ChevronRight } from "@zorel/icons"
import type { ReactNode } from "react"
import { cx } from "../cx"
import { groupTitleStyles } from "./looks"

// The separator is an ::after, so a row keeps its ::before for an edge mark. A row that draws its own border is left alone.
const LINE = "[&>li+li:not(.border-t)]:relative [&>li+li:not(.border-t)]:after:pointer-events-none [&>li+li:not(.border-t)]:after:absolute [&>li+li:not(.border-t)]:after:inset-x-5 [&>li+li:not(.border-t)]:after:top-0 [&>li+li:not(.border-t)]:after:h-px [&>li+li:not(.border-t)]:after:bg-border phone:[&>li+li:not(.border-t)]:after:inset-x-4"
// A long VirtualRows list wraps each row in its own box.
const LONG_LINE = "[&_[data-index]:not([data-index='0'])]:relative [&_[data-index]:not([data-index='0'])]:after:pointer-events-none [&_[data-index]:not([data-index='0'])]:after:absolute [&_[data-index]:not([data-index='0'])]:after:inset-x-5 [&_[data-index]:not([data-index='0'])]:after:top-0 [&_[data-index]:not([data-index='0'])]:after:h-px [&_[data-index]:not([data-index='0'])]:after:bg-border phone:[&_[data-index]:not([data-index='0'])]:after:inset-x-4"

/** The rows inside a ListGroup, parted by one inset hairline. Each row's own side padding is the card's. */
export const listRowsStyles = cx("m-0 flex list-none flex-col p-0", LINE, LONG_LINE)

export interface ListGroupProps {
  title: string
  count?: number | undefined
  /** A few words after the title, never a sentence. */
  note?: ReactNode
  /** At the strip's end: a quiet button. */
  action?: ReactNode
  open?: boolean
  /** Set: the strip folds its rows. */
  onToggle?: (() => void) | undefined
  /** In a panel: from edge to edge of it, with no card. */
  flat?: boolean
  className?: string
  children: ReactNode
}

/** A group of a list screen (inside `<Page list>`): a card whose title stays in view while its rows scroll. On a phone the title sits over the rows. */
export function ListGroup({ title, count, note, action, open = true, onToggle, flat = false, className, children }: ListGroupProps) {
  const heading = (
    <>
      <h2 className={groupTitleStyles}>{title}</h2>
      {count !== undefined && <span className="text-small text-fg-muted tabular-nums">{count}</span>}
    </>
  )
  return (
    <section aria-label={title} className={cx("flex flex-col phone:gap-3", flat ? "-mx-(--page-pad) border-b border-border last:border-b-0 phone:mx-0 phone:border-b-0" : "not-phone:overflow-clip not-phone:rounded-block not-phone:border not-phone:border-border not-phone:bg-surface", className)}>
      <header className="sticky top-0 z-2 flex h-10 flex-none items-center gap-2 border-b border-border bg-surface px-(--page-pad) phone:static phone:h-auto phone:min-h-6 phone:flex-wrap phone:border-0 phone:bg-transparent phone:px-0">
        {onToggle ? (
          <button type="button" className="-ml-1.5 flex cursor-default items-center gap-2 rounded-control-sm border-0 bg-transparent px-1.5 py-0.5 text-inherit [font:inherit] hover:bg-hover active:bg-select touch:min-h-11" aria-expanded={open} onClick={onToggle}>
            {heading}
            <ChevronRight size={14} aria-hidden className={cx("flex-none text-fg-muted transition-transform duration-(--dur-fast) motion-reduce:transition-none", open && "rotate-90")} />
          </button>
        ) : heading}
        {note && <span className="min-w-0 truncate text-small text-fg-muted phone:hidden">{note}</span>}
        {action && <span className="ml-auto flex flex-none items-center gap-2">{action}</span>}
      </header>
      {open && children}
    </section>
  )
}

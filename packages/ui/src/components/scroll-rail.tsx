import { useState } from "react"
import { cx } from "../cx.ts"

/** A rail of short ticks down the edge of a long scrolling thread, one per landmark (a question you asked): the tick of the one
 * you are reading is longer and bright; hovering or focusing a tick opens a card with what it is; pressing it jumps there. The
 * parent places it (it fills the height it is given and centres its ticks); pass at least two items or it draws nothing. */
export interface ScrollRailItem {
  id: string
  /** What the landmark is, in a line (the card's heading). */
  title: string
  /** What follows it (the card's second line), if anything. */
  preview?: string
}

export interface ScrollRailProps {
  items: ReadonlyArray<ScrollRailItem>
  /** The landmark being read: its tick is the long one. */
  activeId: string | undefined
  onSelect: (id: string) => void
  /** Names the rail for assistive tech ("Jump to a message"). */
  label: string
  className?: string
}

export function ScrollRail({ items, activeId, onSelect, label, className }: ScrollRailProps) {
  // The card exists only for the tick pointed at or focused: a long thread has no hidden copies of its questions in the page.
  const [shown, setShown] = useState<string | null>(null)
  if (items.length < 2) return null
  return (
    <nav className={cx("zr-rail absolute top-1/2 right-1.5 z-2 flex max-h-[70%] w-6 -translate-y-1/2", className)} aria-label={label}>
      <ul className="zr-rail-list m-0 flex min-h-0 w-full list-none flex-col items-end p-0">
        {items.map((item) => (
          <li key={item.id} className="zr-rail-item group relative flex min-h-1 w-full shrink grow-0 basis-3.5 items-center justify-end" data-active={item.id === activeId ? "" : undefined} onPointerEnter={() => setShown(item.id)} onPointerLeave={() => setShown(null)} onFocus={(e) => e.target.matches(":focus-visible") && setShown(item.id)} onBlur={() => setShown(null)}>
            <button type="button" className="zr-rail-tick m-0 flex size-full min-h-1 cursor-default appearance-none items-center justify-end border-0 bg-transparent p-0 outline-none before:h-0.5 before:w-2.5 before:origin-right before:rounded-full before:bg-fg-dim before:opacity-55 before:transition-[scale,opacity,background-color] before:duration-(--dur) before:ease-out before:content-[''] group-data-[active]:before:scale-x-[2.2] group-data-[active]:before:bg-fg group-data-[active]:before:opacity-100 group-hover:before:bg-fg group-hover:before:opacity-100 focus-visible:before:bg-fg focus-visible:before:opacity-100 motion-reduce:before:transition-none" aria-label={item.title} aria-current={item.id === activeId ? "location" : undefined} onClick={() => onSelect(item.id)} />
            {shown === item.id ? (
              <span className="zr-rail-card pointer-events-none absolute top-1/2 right-[calc(100%+var(--spacing)*3)] flex w-75 max-w-[60vw] animate-rail-in flex-col gap-1 rounded-menu border border-border-strong bg-float px-3.5 py-3 shadow-float [transform:translate(0,-50%)] motion-reduce:animate-none" aria-hidden>
                <span className="zr-rail-title line-clamp-2 text-body leading-body font-semibold text-fg">{item.title}</span>
                {item.preview ? <span className="zr-rail-preview line-clamp-2 text-small leading-small text-fg-muted">{item.preview}</span> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </nav>
  )
}

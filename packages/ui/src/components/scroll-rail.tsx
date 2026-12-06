import { useState } from "react"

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
}

export function ScrollRail({ items, activeId, onSelect, label }: ScrollRailProps) {
  // The card exists only for the tick pointed at or focused: a long thread has no hidden copies of its questions in the page.
  const [shown, setShown] = useState<string | null>(null)
  if (items.length < 2) return null
  return (
    <nav className="zr-rail" aria-label={label}>
      <ul className="zr-rail-list">
        {items.map((item) => (
          <li key={item.id} className="zr-rail-item" data-active={item.id === activeId ? "" : undefined} onPointerEnter={() => setShown(item.id)} onPointerLeave={() => setShown(null)} onFocus={(e) => e.target.matches(":focus-visible") && setShown(item.id)} onBlur={() => setShown(null)}>
            <button type="button" className="zr-rail-tick" aria-label={item.title} aria-current={item.id === activeId ? "location" : undefined} onClick={() => onSelect(item.id)} />
            {shown === item.id ? (
              <span className="zr-rail-card" aria-hidden>
                <span className="zr-rail-title">{item.title}</span>
                {item.preview ? <span className="zr-rail-preview">{item.preview}</span> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </nav>
  )
}

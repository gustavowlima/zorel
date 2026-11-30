// A long list that mounts only the rows in view (spec 036 front gaps B; `@tanstack/react-virtual`). The list sits inside a
// screen that scrolls as a whole (a page with a header above it, or a panel), so it follows the nearest scrolling ancestor
// and offsets by where it starts in it. Rows are keyed (`getKey`), measured as they mount (a row may grow: editing, a
// disclosure) and placed by transform. A short list (up to `threshold` rows) renders plainly, with the callers' own markup.
import { useVirtualizer } from "@tanstack/react-virtual"
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react"

/** Rows that render plainly: the cost of measuring is not worth it, and focus and tab order stay as written. */
const PLAIN_UP_TO = 40
const OVERSCAN = 6

interface VirtualRowsProps<T> {
  items: ReadonlyArray<T>
  /** A stable id per row: the row keeps its state (an open editor) when the list changes around it. */
  getKey: (item: T, index: number) => string
  /** A row's height before it is measured, in px. */
  estimate: number
  /** The row's content; with `list` it goes inside the `li` this component makes. */
  render: (item: T, index: number) => ReactNode
  /** A `ul` of `li` rows instead of a `div` of the callers' own row elements. */
  list?: boolean
  className?: string
  /** A class for each row's element (`li` with `list`, else a `div`): in plain mode too, so the styling is the same. */
  rowClassName?: string
  /** The list element is itself what scrolls (a card with its own max height): it follows itself, not an ancestor. */
  own?: boolean
  /** Hairlines between rows (a card of rows). */
  separated?: boolean
  threshold?: number
  label?: string
  /** Attributes for the list element itself (a tree's role, key handlers, tab stop). */
  hostProps?: HTMLAttributes<HTMLElement>
  /** The ARIA role of the wrapper this component puts around each row once windowed (`none`: the callers' rows own their roles). */
  rowRole?: string
  /** An index to keep in view when it changes (the row a key moved to may be one that is not mounted). */
  reveal?: number | undefined
}

const scrolls = (el: HTMLElement) => /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)

/** The nearest ancestor that scrolls; the document when none does. */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) if (scrolls(p)) return p
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

function Virtual<T>({ items, getKey, estimate, render, list, className, rowClassName, own, separated, label, hostProps, rowRole, reveal }: VirtualRowsProps<T>) {
  const host = useRef<HTMLDivElement & HTMLUListElement>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [margin, setMargin] = useState(0)
  // Where the list starts inside its scroller can move (a card above it opens): read again after every render, set only on a change.
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const parent = own ? el : scrollParent(el)
    setScroller(parent)
    setMargin(own ? 0 : Math.round(el.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop))
  })
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: () => estimate,
    overscan: OVERSCAN,
    scrollMargin: margin,
    getItemKey: (index) => getKey(items[index] as T, index)
  })
  useEffect(() => {
    if (reveal !== undefined && reveal >= 0 && reveal < items.length) virtual.scrollToIndex(reveal)
    // Only a new index scrolls; the virtualizer object changes every render.
  }, [reveal]) // eslint-disable-line react-hooks/exhaustive-deps
  // An own scroller holds a taller inner box, so a `ul` could not hold the rows directly: ARIA says list and item instead.
  const Tag = list && !own ? "ul" : "div"
  const Row = list && !own ? "li" : "div"
  const rows = virtual.getVirtualItems().map((item) => (
    <Row
      key={item.key}
      ref={virtual.measureElement}
      role={rowRole ?? (list && own ? "listitem" : undefined)}
      className={rowClassName}
      data-index={item.index}
      data-key={String(item.key)}
      style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${item.start - margin}px)`, ...(separated && item.index > 0 ? { borderTop: "1px solid var(--color-border)" } : {}) }}
    >
      {render(items[item.index] as T, item.index)}
    </Row>
  ))
  const box = { position: "relative", height: virtual.getTotalSize() } as const
  if (own) {
    return (
      <div ref={host} className={className} role={list ? "list" : undefined} aria-label={label} {...hostProps} style={{ overflowY: "auto" }}>
        <div style={box}>{rows}</div>
      </div>
    )
  }
  return (
    <Tag ref={host} className={className} aria-label={label} {...hostProps} style={{ ...box, listStyle: "none", margin: 0, padding: 0 }}>
      {rows}
    </Tag>
  )
}

export function VirtualRows<T>(props: VirtualRowsProps<T>) {
  const { items, getKey, render, list, className, rowClassName, label, hostProps, threshold = PLAIN_UP_TO } = props
  if (items.length > threshold) return <Virtual {...props} />
  const Tag = list ? "ul" : "div"
  return (
    <Tag className={className} aria-label={label} {...hostProps}>
      {items.map((item, index) => {
        const key = getKey(item, index)
        if (list) return <li key={key} className={rowClassName}>{render(item, index)}</li>
        return rowClassName ? <div key={key} className={rowClassName}>{render(item, index)}</div> : <Fragment key={key}>{render(item, index)}</Fragment>
      })}
    </Tag>
  )
}

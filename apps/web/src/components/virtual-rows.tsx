// A long list that mounts only the rows in view (spec 036 front gaps B; LegendList, `@legendapp/list/react`). The list sits
// inside a screen that scrolls as a whole (a page with a header above it, or a panel), so it follows the nearest scrolling
// ancestor (`scrollElement`; the window when it is the document). Rows are keyed (`getKey`), measured as they mount (a row may
// grow: editing, a disclosure) and placed by the list. A short list (up to `threshold` rows) renders plainly, with the callers'
// own markup. LegendList draws divs only, so a windowed `list` is a `role="list"` of `role="listitem"` rows, not a ul of li.
import { LegendList, type LegendListRef } from "@legendapp/list/react"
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
  /**
   * The row's content; with `list` it goes inside the `li` this component makes. A windowed row is re-drawn only when its item or
   * `render` changes (LegendList caches a row by key, item and `extraData`, and `render` is the `extraData`): a `render` that reads
   * caller state (an open editor, the current page) must be a fresh function when that state changes. An inline arrow is.
   */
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

/** What the list hands back for its scroll view (LegendList does not export the type). */
type ScrollHandle = ReturnType<LegendListRef["getNativeScrollRef"]>

const scrolls = (el: HTMLElement) => /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)

/** The nearest ancestor that scrolls; "window" when none does (the document scrolls). */
function scrollParent(el: HTMLElement): HTMLElement | "window" {
  for (let p = el.parentElement; p; p = p.parentElement) if (scrolls(p)) return p
  return "window"
}

function Virtual<T>({ items, getKey, estimate, render, list, className, rowClassName, own, separated, label, hostProps, rowRole, reveal }: VirtualRowsProps<T>) {
  const listRef = useRef<LegendListRef>(null)
  const host = useRef<ScrollHandle>(null)
  // The ancestor can only be found once the list is in the page (state: the list follows it from the next render, before paint).
  const [scroller, setScroller] = useState<HTMLElement | "window" | null>(null)
  useLayoutEffect(() => {
    if (own || scroller) return
    const box = host.current && "getContentNode" in host.current ? host.current.getContentNode?.()?.parentElement : null
    if (box) setScroller(scrollParent(box))
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new `reveal` index scrolls; `items.length` changing must not.
  useEffect(() => {
    if (reveal !== undefined && reveal >= 0 && reveal < items.length) void listRef.current?.scrollIndexIntoView({ index: reveal, animated: false })
  }, [reveal])
  const itemRole = rowRole ?? (list ? "listitem" : undefined)
  // Only the rows mounted are in the page: a screen reader is told how many there are and which one this is.
  const ranked = !!itemRole && itemRole !== "none"
  // Without an own scroller the list follows its nearest scrolling ancestor, or the window when the document scrolls.
  const follow = own ? {} : scroller === "window" ? { useWindowScroll: true } : { scrollElement: scroller }
  return (
    <LegendList
      ref={listRef}
      refScrollView={host}
      data={items}
      keyExtractor={(item, index) => getKey(item, index)}
      estimatedItemSize={estimate}
      drawDistance={OVERSCAN * estimate}
      className={className}
      aria-label={label}
      role={list ? "list" : undefined}
      {...(hostProps as Omit<HTMLAttributes<HTMLDivElement>, "onLoad" | "onScroll">)}
      {...follow}
      extraData={render}
      renderItem={({ item, index }) => (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is dynamic; the size and position are set only when `ranked` is true, i.e. when the role is a real item role.
        <div
          role={itemRole}
          className={rowClassName}
          aria-setsize={ranked ? items.length : undefined}
          aria-posinset={ranked ? index + 1 : undefined}
          data-index={index}
          data-key={getKey(item, index)}
          style={separated && index > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined}
        >
          {render(item, index)}
        </div>
      )}
    />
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

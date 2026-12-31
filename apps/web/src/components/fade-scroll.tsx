// A scroll area whose content fades at an edge only while there is more past it. With its scrollbar, the bar itself never fades;
// `bar={false}` shows none. The mask is in fade-scroll.css: it reads the data attributes set here.
import { cx } from "@zorel/ui"
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react"
import "./fade-scroll.css"

export function FadeScroll({ box, axis = "y", bar = true, className, inner, onScroll, children, ...props }: {
  /** The scrolling element, for an owner that moves it. */
  box?: RefObject<HTMLDivElement | null>
  axis?: "x" | "y"
  bar?: boolean
  className?: string
  /** The classes of the content, when it is not one plain column. */
  inner?: string
  onScroll?: () => void
  children: ReactNode
  role?: "group" | "region"
  /** A scroll area a keyboard can reach. */
  tabIndex?: number
  "aria-label"?: string
  "aria-describedby"?: string
}) {
  const own = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const scroller = box ?? own
  const [before, setBefore] = useState(false)
  const [after, setAfter] = useState(false)
  const measure = () => {
    const el = scroller.current
    if (!el) return
    const [at, room] = axis === "x" ? [el.scrollLeft, el.scrollWidth - el.clientWidth] : [el.scrollTop, el.scrollHeight - el.clientHeight]
    setBefore(at > 1)
    setAfter(room - at > 1)
  }
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === "undefined" || !scroller.current || !content.current) return
    const watch = new ResizeObserver(measure)
    watch.observe(scroller.current)
    watch.observe(content.current)
    return () => watch.disconnect()
  }, [])
  return (
    <div {...props} ref={scroller} data-axis={axis} data-bar={bar} data-before={before || undefined} data-after={after || undefined}
      className={cx("fade-scroll overscroll-contain", axis === "x" ? "overflow-x-auto" : "overflow-y-auto", bar && "[scrollbar-gutter:stable]", className)}
      onScroll={() => { measure(); onScroll?.() }}>
      <div ref={content} className={inner ?? "grid min-h-full grid-cols-1"}>{children}</div>
    </div>
  )
}

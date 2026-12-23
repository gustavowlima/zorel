// A scroll column whose text fades at an edge only while there is more past it; the scrollbar itself never fades. The mask is
// in meeting-bot.css (.fade-scroll): it reads the two data attributes set here.
import { cx } from "@zorel/ui"
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react"
import "./meeting-bot.css"

export function FadeScroll({ box, className, onScroll, children }: {
  /** The scrolling element, for an owner that moves it. */
  box?: RefObject<HTMLDivElement | null>
  className?: string
  onScroll?: () => void
  children: ReactNode
}) {
  const own = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const scroller = box ?? own
  const [above, setAbove] = useState(false)
  const [below, setBelow] = useState(false)
  const measure = () => {
    const el = scroller.current
    if (!el) return
    setAbove(el.scrollTop > 1)
    setBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 1)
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
    <div ref={scroller} data-above={above || undefined} data-below={below || undefined}
      className={cx("fade-scroll overflow-y-auto overscroll-contain [scrollbar-gutter:stable]", className)}
      onScroll={() => { measure(); onScroll?.() }}>
      <div ref={content} className="grid min-h-full grid-cols-1">{children}</div>
    </div>
  )
}

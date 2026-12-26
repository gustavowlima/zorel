import { ChevronLeft, ChevronRight } from "@zorel/icons"
import { cx } from "../cx"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"

export interface ScrollRowProps {
  children: ReactNode
  /** Names the two arrow buttons ("Scroll left" / "Scroll right"). */
  labels: { back: string; forward: string }
  className?: string
}

const STEP = 200 // px an arrow scrolls

// The edge that hides more fades out (a mask), by which sides have more. Complete class strings, so Tailwind sees them.
const FADE = {
  none: "",
  forward: "[mask-image:linear-gradient(to_right,black_calc(100%_-_var(--spacing)*20),transparent_calc(100%_-_var(--spacing)*7))]",
  back: "[mask-image:linear-gradient(to_left,black_calc(100%_-_var(--spacing)*20),transparent_calc(100%_-_var(--spacing)*7))]",
  both: "[mask-image:linear-gradient(to_right,transparent_calc(var(--spacing)*7),black_calc(var(--spacing)*20),black_calc(100%_-_var(--spacing)*20),transparent_calc(100%_-_var(--spacing)*7))]"
} as const
const ARROW = "zr-scrollrow-arrow absolute top-1/2 z-1 inline-flex size-(--control-h-xs) -translate-y-1/2 cursor-default items-center justify-center rounded-item border-0 bg-transparent p-0 text-fg-secondary hover:bg-hover hover:text-fg"

/** One row that never wraps: it scrolls sideways when its content does not fit (no scrollbar), fades the edge that hides
 * more, shows an arrow at that edge, and brings a focused child into view. Popovers of the children render in a portal, so
 * the clipped row does not cut them. */
export function ScrollRow({ children, labels, className }: ScrollRowProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ back: false, forward: false })
  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const back = el.scrollLeft > 1
    const forward = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setMore((prev) => (prev.back === back && prev.forward === forward ? prev : { back, forward }))
  }, [])
  useEffect(() => {
    measure()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(measure)
    if (scroller.current) watch.observe(scroller.current)
    if (inner.current) watch.observe(inner.current)
    return () => watch.disconnect()
  }, [measure])
  const by = (dx: number) => scroller.current?.scrollBy({ left: dx, behavior: "smooth" })
  return (
    <div className={cx("zr-scrollrow relative flex min-w-0 items-center", className)} data-back={more.back || undefined} data-forward={more.forward || undefined}>
      {more.back && (
        <button type="button" className={cx(ARROW, "left-0")} data-side="back" aria-label={labels.back} onMouseDown={(e) => e.preventDefault()} onClick={() => by(-STEP)}>
          <ChevronLeft size={14} aria-hidden />
        </button>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: onScroll and onFocus only observe (measure, keep the focused child in view); the interactive things are the children */}
      <div ref={scroller} className={cx("zr-scrollrow-scroller min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", FADE[more.back ? (more.forward ? "both" : "back") : more.forward ? "forward" : "none"])} onScroll={measure} onFocus={(e) => e.target.scrollIntoView?.({ block: "nearest", inline: "nearest" })}>
        <div ref={inner} className="zr-scrollrow-inner flex w-max min-w-full items-center">{children}</div>
      </div>
      {more.forward && (
        <button type="button" className={cx(ARROW, "right-0")} data-side="forward" aria-label={labels.forward} onMouseDown={(e) => e.preventDefault()} onClick={() => by(STEP)}>
          <ChevronRight size={14} aria-hidden />
        </button>
      )}
    </div>
  )
}

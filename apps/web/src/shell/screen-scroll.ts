// The frame's <main> is the one scroller most screens share: a new screen opens at its top, and Back finds a screen where it was left.
// A change of the query alone (a tab, an open task) is the same screen and stays put.
import { useLayoutEffect, useRef } from "react"
import { useLocation, useNavigationType } from "react-router"

/** How long a screen has to load the rows that make it tall enough again. */
const SETTLE_MS = 1500

export function useScreenScroll() {
  const main = useRef<HTMLElement>(null)
  const left = useRef(new Map<string, number>())
  const { key, pathname } = useLocation()
  const back = useNavigationType() === "POP"
  const shown = useRef({ key, pathname })
  useLayoutEffect(() => {
    const el = main.current
    if (!el) return
    const same = shown.current.pathname === pathname
    shown.current = { key, pathname }
    if (same) {
      left.current.set(key, el.scrollTop)
      return
    }
    const goal = back ? (left.current.get(key) ?? 0) : 0
    el.scrollTop = goal
    if (!goal) return
    const until = performance.now() + SETTLE_MS
    let frame = 0
    const settle = () => {
      if (Math.abs(el.scrollTop - goal) > 1) el.scrollTop = goal
      if (performance.now() < until) frame = requestAnimationFrame(settle)
    }
    const stop = () => cancelAnimationFrame(frame)
    frame = requestAnimationFrame(settle)
    // The person's own scroll wins.
    for (const event of ["touchstart", "wheel", "keydown"]) el.addEventListener(event, stop, { once: true, passive: true })
    return () => {
      stop()
      for (const event of ["touchstart", "wheel", "keydown"]) el.removeEventListener(event, stop)
    }
  }, [key, pathname, back])
  const onScroll = () => {
    if (main.current) left.current.set(shown.current.key, main.current.scrollTop)
  }
  return { ref: main, onScroll }
}

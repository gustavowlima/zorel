// Content that opens and closes with a slide: the height eases between 0 and its natural size (a grid row going 0fr → 1fr),
// the content fades with it, and once closed it leaves the page (no hidden tab stops, nothing for a screen reader). With
// motion off (Settings > Appearance, or the system's reduced motion) it simply appears and goes.
import { type ReactNode, useEffect, useState } from "react"
import { cx } from "../cx"

const SLIDE_MS = 220 // a little over --dur, so the exit has finished before the content is removed

/** Whether things may move now: not with motion off in Settings, nor with the system's reduced motion. */
export const animates = (): boolean =>
  document.documentElement.dataset.motion !== "off" && typeof window.matchMedia === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function Collapse({ open, id, className, children }: { open: boolean; id?: string; className?: string; children: ReactNode }) {
  const [present, setPresent] = useState(open) // in the page
  const [shown, setShown] = useState(open) // at full height (the class that animates)
  useEffect(() => {
    if (open) {
      setPresent(true)
      if (!animates()) return setShown(true)
      const frame = requestAnimationFrame(() => setShown(true)) // one frame closed first, so the height has somewhere to grow from
      return () => cancelAnimationFrame(frame)
    }
    setShown(false)
    if (!animates()) return setPresent(false)
    const timer = setTimeout(() => setPresent(false), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [open])
  if (!present && !open) return null
  return (
    <div id={id} className={cx("zr-collapse grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-(--dur) ease-out data-[open=true]:grid-rows-[1fr] data-[open=true]:opacity-100", className)} data-open={shown && open}>
      <div className="zr-collapse-inner min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

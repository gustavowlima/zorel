// Keeps a panel on screen while it plays its exit: `show` false marks the wrapper as leaving (components.css animates `.zr-drawer`
// out of it) and unmounts after the exit duration. Reduced motion and "motion off" unmount at once.
import { type ReactNode, useEffect, useRef, useState } from "react"

/** The exit animation's length (ms): the theme's `--dur`. */
export const EXIT_MS = 180

const instant = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off"

export function Presence({ show, children }: { show: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(show)
  const last = useRef(children) // what was on screen: the caller's content is often already gone when it leaves
  if (show) last.current = children
  useEffect(() => {
    if (show) return setMounted(true)
    if (!mounted) return
    if (instant()) return setMounted(false)
    const timer = setTimeout(() => setMounted(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [show, mounted])
  if (!show && !mounted) return null
  return <div className={show ? "contents" : "zr-leaving contents"}>{last.current}</div>
}

// Keeps a panel on screen while it plays its exit: `show` false marks the wrapper as leaving (components.css animates `.zr-drawer`
// out of it) and unmounts after the exit duration. Reduced motion and "motion off" unmount at once.
import { type ReactNode, useEffect, useRef, useState } from "react"

/** The exit animation's length (ms): the theme's `--dur`. */
export const EXIT_MS = 180

const instant = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off"

/** `keep`: once shown, what leaves is hidden instead of unmounted, so it comes back as it was (open files, a shell, a browser). */
export function Presence({ show, keep = false, children }: { show: boolean; keep?: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(show)
  const shown = useRef(show)
  if (show) shown.current = true
  const last = useRef(children) // what was on screen: the caller's content is often already gone when it leaves
  if (show) last.current = children
  useEffect(() => {
    if (show) return setMounted(true)
    if (!mounted) return
    if (instant()) return setMounted(false)
    const timer = setTimeout(() => setMounted(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [show, mounted])
  const gone = !show && !mounted
  if (gone && !(keep && shown.current)) return null
  return <div hidden={gone} className={gone ? "hidden" : show ? "contents" : "zr-leaving contents"}>{gone ? children : last.current}</div>
}

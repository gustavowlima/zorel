import { type RefObject, useEffect } from "react"

/** The faces inside `box` (its children) look at the pointer and at what is typed: each gets `--x` and `--y`, from -1 to 1, for the CSS
 * (auth-theme.css) to move its eyes by. Nothing moves when motion is off. */
export function useGaze(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off") return
    const look = (x: number, y: number) => {
      for (const face of (box.current?.children ?? []) as Iterable<HTMLElement>) {
        const r = face.getBoundingClientRect()
        const dx = x - r.left - r.width / 2
        const dy = y - r.top - r.height / 2
        const far = Math.hypot(dx, dy) || 1
        const k = Math.min(1, far / 160) / far
        face.style.setProperty("--x", (dx * k).toFixed(3))
        face.style.setProperty("--y", (dy * k).toFixed(3))
      }
    }
    const onMove = (e: PointerEvent) => look(e.clientX, e.clientY)
    // About where the text ends: close enough for a glance.
    const onType = (e: Event) => {
      if (!(e.target instanceof HTMLInputElement)) return
      const r = e.target.getBoundingClientRect()
      look(r.left + Math.min(14 + e.target.value.length * 8, r.width - 28), r.top + r.height / 2)
    }
    window.addEventListener("pointermove", onMove)
    document.addEventListener("focusin", onType)
    document.addEventListener("input", onType)
    return () => {
      window.removeEventListener("pointermove", onMove)
      document.removeEventListener("focusin", onType)
      document.removeEventListener("input", onType)
    }
  }, [box])
}

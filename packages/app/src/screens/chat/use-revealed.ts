// The text of a live reply shown a few frames per delta, not in jumps (the web's ~6 frames). Text already there when
// the reply mounts (a reload mid-turn) shows at once; a text that shrinks (a failover starts the reply over) cuts back.
import { useEffect, useRef, useState } from "react"
import { revealStep } from "./model/rules"

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

/** How many UTF-16 units of a text of length `total` are on screen. No frame runs once it is all shown. */
export function useRevealed(total: number): number {
  const [shown, setShown] = useState(total)
  const at = useRef(total)

  useEffect(() => {
    if (total < at.current || reduced() || typeof requestAnimationFrame !== "function") {
      at.current = total
      setShown(total)
      return
    }
    let frame = 0
    const step = () => {
      at.current = revealStep(at.current, total)
      setShown(at.current)
      if (at.current < total) frame = requestAnimationFrame(step)
    }
    if (at.current < total) frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [total])

  return Math.min(shown, total)
}

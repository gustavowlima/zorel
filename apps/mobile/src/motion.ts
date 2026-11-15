// The system's "Reduce motion": no blinking cursor, turning ring or pulsing skeleton, and the logo stays still.
import { useEffect, useState } from "react"
import { AccessibilityInfo } from "react-native"

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let live = true
    AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setReduced(on)
    })
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced)
    return () => {
      live = false
      sub.remove()
    }
  }, [])
  return reduced
}

// "Reduce transparency" (iOS): the menu, notices and tips go opaque.
export function useReducedTransparency(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let live = true
    AccessibilityInfo.isReduceTransparencyEnabled().then((on) => {
      if (live) setReduced(on)
    })
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduced)
    return () => {
      live = false
      sub.remove()
    }
  }, [])
  return reduced
}

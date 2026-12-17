// The system's "Reduce motion": no blinking cursor, turning ring or pulsing skeleton, and the logo stays still.
import { useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Animated } from "react-native"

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


// Press feedback: a spring down to 0.97 and back (transform only). Still under reduced motion.
export function usePressScale(to = 0.97) {
  const reduced = useReducedMotion()
  const scale = useRef(new Animated.Value(1)).current
  const spring = (v: number) => () => {
    if (!reduced) Animated.spring(scale, { toValue: v, speed: 40, bounciness: 6, useNativeDriver: true }).start()
  }
  return { style: { transform: [{ scale }] }, onPressIn: spring(to), onPressOut: spring(1) }
}

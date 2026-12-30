// Zorel's mark, the same paths as apps/web/public/brand/logo.svg: an agent's face in a speech bubble with the team behind it, in
// its own colours. Under 20 px the eyes are larger, as in favicon.svg. It appears with a small pop and, while `busy`, blinks.
// Under reduced motion it is the plain mark.
import { useEffect, useRef } from "react"
import { Animated, Easing, StyleSheet } from "react-native"
import Svg, { Path, Rect } from "react-native-svg"
import { useReducedMotion } from "./motion"

const BLINK_MS = 120
const REST_MS = 1600

const EYES = {
  small: { x: [35, 62], y: 45, width: 14, height: 25, rx: 6 },
  normal: { x: [39.5, 62.5], y: 49, width: 9, height: 18, rx: 4.5 }
} as const

export function Logo({ size, busy = false }: { size: number; busy?: boolean }) {
  const reduced = useReducedMotion()
  const shown = useRef(new Animated.Value(reduced ? 1 : 0)).current
  const open = useRef(new Animated.Value(1)).current
  const { x, ...eye } = EYES[size < 20 ? "small" : "normal"]

  useEffect(() => {
    if (reduced) {
      shown.setValue(1)
      return
    }
    Animated.timing(shown, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }).start()
  }, [reduced, shown])

  useEffect(() => {
    if (reduced || !busy) return
    const lid = (toValue: number) => Animated.timing(open, { toValue, duration: BLINK_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const loop = Animated.loop(Animated.sequence([Animated.delay(REST_MS), lid(0.1), lid(1)]))
    loop.start()
    return () => {
      loop.stop()
      open.setValue(1)
    }
  }, [busy, reduced, open])

  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] })

  return (
    <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, opacity: shown, transform: [{ scale }] }}>
      <Svg width={size} height={size} viewBox="0 0 112 112">
        <Path fill="#8fb9ff" d="M17 43C12 28 24 8 43 5C57 2 67 10 74 21L43 81C22 90 3 76 5 61C6 53 11 47 17 43Z" />
        <Path fill="#2767d9" d="M20 57C20 34 43 20 70 20H79C96 20 106 33 106 49V55C106 71 96 81 81 84C77 94 66 98 52 98H43C34 98 27 102 23 104C21 105 20 103 20 100V93L21 90V62Z" />
        <Path fill="#090f20" d="M20 61C20 45 32 35 48 35H69C83 35 92 44 92 57V62C92 74 84 81 72 81H48C35 81 26 86 20 94Z" />
      </Svg>
      {/* The eyes sit close to the middle of the box, so closing them about its centre reads as a blink. */}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scaleY: open }] }]}>
        <Svg width={size} height={size} viewBox="0 0 112 112">
          {x.map((at) => <Rect key={at} x={at} {...eye} fill="#eee" />)}
        </Svg>
      </Animated.View>
    </Animated.View>
  )
}

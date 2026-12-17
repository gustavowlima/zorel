import type { ColorValue } from "react-native"
// Zorel's mark, drawn from the same paths as apps/desktop/assets/logo.svg (100×100 units): a core, two quarter arcs
// round it and a dot at the end of each, always in the text colour. Drawn with react-native-svg so the arcs keep an
// even weight (views with a per-side border tapered at the corners). It appears with a small pop and, while `busy`,
// turns half a turn at a time with a short rest; the mark is the same after a half turn, so it always comes to rest
// looking like the logo. Under reduced motion it is the plain mark.
import { useEffect, useRef } from "react"
import { Animated, Easing } from "react-native"
import Svg, { Circle, Path } from "react-native-svg"
import { useReducedMotion } from "./motion"
import { color as palette } from "./theme"

const TURN_MS = 1100
const REST_MS = 450

export function Logo({ size, color = palette.text, busy = false }: { size: number; color?: ColorValue; busy?: boolean }) {
  const reduced = useReducedMotion()
  const shown = useRef(new Animated.Value(reduced ? 1 : 0)).current
  const turn = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (reduced) {
      shown.setValue(1)
      return
    }
    Animated.timing(shown, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }).start()
  }, [reduced, shown])

  useEffect(() => {
    if (reduced || !busy) {
      // A turn under way finishes (a half turn looks the same), then it rests.
      turn.stopAnimation((at) => {
        if (reduced || at === 0) turn.setValue(0)
        else Animated.timing(turn, { toValue: 1, duration: Math.max(0, (1 - at) * TURN_MS), easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => turn.setValue(0))
      })
      return
    }
    const loop = Animated.loop(Animated.sequence([Animated.timing(turn, { toValue: 1, duration: TURN_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }), Animated.delay(REST_MS), Animated.timing(turn, { toValue: 0, duration: 0, useNativeDriver: true })]))
    loop.start()
    return () => loop.stop()
  }, [busy, reduced, turn])

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] })
  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] })

  return (
    <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, opacity: shown, transform: [{ rotate }, { scale }] }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx={50} cy={50} r={11} fill={color} />
        <Path d="M18 50a32 32 0 0 1 32-32" stroke={color} strokeWidth={9} fill="none" />
        <Circle cx={50} cy={18} r={7} fill={color} />
        <Path d="M82 50a32 32 0 0 1-32 32" stroke={color} strokeWidth={9} fill="none" />
        <Circle cx={50} cy={82} r={7} fill={color} />
      </Svg>
    </Animated.View>
  )
}

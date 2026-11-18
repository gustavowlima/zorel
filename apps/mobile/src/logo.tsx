// Zorel's mark (apps/desktop/assets/logo.svg, alive in apps/desktop/src/ui/mark.rs): a core, two quarter arcs round it
// and a dot at the end of each, always in the text colour. Drawn with views in the SVG's 100×100 units: an arc is one
// coloured side of a ring, turned so it runs from the left round to the top (and from the right round to the bottom).
// It appears with a small pop and, while `busy`, turns half a turn at a time with a short rest; the mark is the same
// after a half turn, so it always comes to rest looking like the logo. Under reduced motion it is the plain mark.
import { useEffect, useRef } from "react"
import { Animated, Easing, View } from "react-native"
import { useReducedMotion } from "./motion.ts"
import { color as palette } from "./theme.ts"

const CORE = 11
const ARC = 32
const ARC_W = 9
const DOT = 7
const TURN_MS = 1100
const REST_MS = 450

export function Logo({ size, color = palette.text, busy = false }: { size: number; color?: string; busy?: boolean }) {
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

  const k = size / 100
  const ring = (ARC * 2 + ARC_W) * k
  const ringAt = (50 - ARC - ARC_W / 2) * k
  const circle = (r: number, cx: number, cy: number) => ({ position: "absolute" as const, width: r * 2 * k, height: r * 2 * k, borderRadius: r * k, left: (cx - r) * k, top: (cy - r) * k, backgroundColor: color })
  const arc = (side: "borderTopColor" | "borderBottomColor") => ({
    position: "absolute" as const,
    left: ringAt,
    top: ringAt,
    width: ring,
    height: ring,
    borderRadius: ring / 2,
    borderWidth: ARC_W * k,
    borderColor: "transparent",
    [side]: color,
    transform: [{ rotate: "-45deg" }]
  })
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] })
  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] })

  return (
    <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, opacity: shown, transform: [{ rotate }, { scale }] }}>
      <View style={circle(CORE, 50, 50)} />
      <View style={arc("borderTopColor")} />
      <View style={circle(DOT, 50, 18)} />
      <View style={arc("borderBottomColor")} />
      <View style={circle(DOT, 50, 82)} />
    </Animated.View>
  )
}

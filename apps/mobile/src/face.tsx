// An agent's face (Doop DeskFace): a solid disc in the agent's raw hue and two short dark pill eyes a touch above the
// centre. The eyes blink now and then, each hue on its own rhythm so faces side by side never blink together. Its
// state shows on it: working = an accent ring with a second one growing out from the centre; waiting on you = an amber
// dot; done = happy eyes. Reduced motion: no blink, the ring stays still. Decorative: the row around it says who.
import type { Agent } from "@zorel/contracts"
import { useEffect, useRef } from "react"
import { Animated, Easing, View } from "react-native"
import { useReducedMotion } from "./motion.ts"
import { agentHues, color } from "./theme.ts"

export type FaceState = "idle" | "working" | "waiting" | "done"

// The agent's hue: its place among the agents of its project (global agents among the global ones), as the web does.
export const toneOf = (agent: Pick<Agent, "id" | "projectId">, agents: ReadonlyArray<Pick<Agent, "id" | "projectId">>) =>
  Math.max(0, agents.filter((a) => a.projectId === agent.projectId).findIndex((a) => a.id === agent.id))

// Each hue's blink: its period and its first delay (ms), as DeskFace's CSS.
const BLINK = [
  { every: 4200, after: 0 },
  { every: 5100, after: 1300 },
  { every: 4700, after: 2100 },
  { every: 5600, after: 700 }
] as const
const RING_OUT = 4 // the ring sits 4 outside the face
const RING_W = 1.5

export function Face({ tone, size, state = "idle" }: { tone: number; size: number; state?: FaceState }) {
  const i = ((tone % agentHues.length) + agentHues.length) % agentHues.length
  const eyeW = Math.max(2, size * 0.12)
  const eyeH = Math.max(4, size * 0.24)
  const dot = Math.max(10, Math.min(12, Math.round(size * 0.28)))
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      {state === "working" && <Ring size={size} />}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: agentHues[i], alignItems: "center", justifyContent: "center" }}>
        {state === "done" ? (
          <View style={{ flexDirection: "row", gap: size * 0.14, transform: [{ translateY: -size * 0.04 }] }}>
            {[0, 1].map((k) => (
              <View key={k} style={{ width: size * 0.22, height: size * 0.11, borderTopLeftRadius: size, borderTopRightRadius: size, borderWidth: Math.max(1.5, size / 14), borderBottomWidth: 0, borderColor: color.onAgent }} />
            ))}
          </View>
        ) : (
          <Eyes w={eyeW} h={eyeH} gap={size * 0.24} lift={size * 0.06} blink={BLINK[i]!} />
        )}
      </View>
      {state === "waiting" && <View style={{ position: "absolute", right: -2, top: -2, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color.warning, borderWidth: 2, borderColor: color.canvas }} />}
    </View>
  )
}

function Eyes({ w, h, gap, lift, blink }: { w: number; h: number; gap: number; lift: number; blink: { every: number; after: number } }) {
  const reduced = useReducedMotion()
  const open = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (reduced) {
      open.setValue(1)
      return
    }
    const close = (to: number, ms: number) => Animated.timing(open, { toValue: to, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const loop = Animated.loop(Animated.sequence([Animated.delay(blink.every * 0.93), close(0.12, 100), close(1, 120)]))
    const start = setTimeout(() => loop.start(), blink.after)
    return () => {
      clearTimeout(start)
      loop.stop()
    }
  }, [blink, open, reduced])
  return (
    <Animated.View style={{ flexDirection: "row", gap, transform: [{ translateY: -lift }, { scaleY: open }] }}>
      <View style={{ width: w, height: h, borderRadius: w, backgroundColor: color.onAgent }} />
      <View style={{ width: w, height: h, borderRadius: w, backgroundColor: color.onAgent }} />
    </Animated.View>
  )
}

// Working: a still accent ring, and a second one that grows out of the face and fades (not a spin in place).
function Ring({ size }: { size: number }) {
  const reduced = useReducedMotion()
  const grow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) return
    const loop = Animated.loop(Animated.timing(grow, { toValue: 1, duration: 1600, easing: Easing.out(Easing.cubic), useNativeDriver: true }))
    loop.start()
    return () => loop.stop()
  }, [reduced, grow])
  const d = size + RING_OUT * 2
  const ring = { position: "absolute" as const, left: -RING_OUT, top: -RING_OUT, width: d, height: d, borderRadius: d / 2, borderWidth: RING_W, borderColor: color.accentText }
  return (
    <>
      <View style={ring} />
      {!reduced && (
        <Animated.View
          style={[
            ring,
            {
              opacity: grow.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
              transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [size / d, 1.3] }) }]
            }
          ]}
        />
      )}
    </>
  )
}

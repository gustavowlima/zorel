// An agent's face, as on the web (apps/web/src/ui/face.tsx): a round in the agent's hue mixed into the raised tone and
// two eyes. Its state shows on it: working = a blue ring 1.5 wide, 2.5 off the face (turning, unless reduced motion);
// waiting on you = an amber dot; done = happy eyes. Decorative: the row or header around it says who and what.
import type { Agent } from "@zorel/contracts"
import { useEffect, useRef } from "react"
import { Animated, Easing, View } from "react-native"
import { useReducedMotion } from "./motion.ts"
import { agentHues, color, mix } from "./theme.ts"

export type FaceState = "idle" | "working" | "waiting" | "done"

// The agent's hue: its place among the agents of its project (global agents among the global ones), as the web does.
export const toneOf = (agent: Pick<Agent, "id" | "projectId">, agents: ReadonlyArray<Pick<Agent, "id" | "projectId">>) =>
  Math.max(0, agents.filter((a) => a.projectId === agent.projectId).findIndex((a) => a.id === agent.id))

const RING_GAP = 2.5
const RING_W = 1.5

export function Face({ tone, size, state = "idle" }: { tone: number; size: number; state?: FaceState }) {
  const hue = agentHues[((tone % agentHues.length) + agentHues.length) % agentHues.length]!
  const eyeW = size * 0.12
  const eyeH = size * 0.3
  const happy = state === "done"
  const dot = Math.max(10, Math.min(12, Math.round(size * 0.28)))
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: mix(hue, color.raised, 0.26), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: size * 0.14 }}>
        {[0, 1].map((i) => (
          <View
            key={i}
            style={
              happy
                ? { width: size * 0.22, height: size * 0.11, borderTopLeftRadius: size, borderTopRightRadius: size, borderWidth: 2, borderBottomWidth: 0, borderColor: color.eye, marginTop: -size * 0.04 }
                : { width: eyeW, height: eyeH, borderRadius: eyeW, backgroundColor: color.eye, marginTop: -size * 0.06 }
            }
          />
        ))}
      </View>
      {state === "working" && <Ring size={size} />}
      {state === "waiting" && <View style={{ position: "absolute", right: -2, top: -2, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color.warning, borderWidth: 2, borderColor: color.canvas }} />}
    </View>
  )
}

function Ring({ size }: { size: number }) {
  const reduced = useReducedMotion()
  const spin = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) return
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }))
    loop.start()
    return () => loop.stop()
  }, [reduced, spin])
  const d = size + (RING_GAP + RING_W) * 2
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] })
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: -(RING_GAP + RING_W),
        top: -(RING_GAP + RING_W),
        width: d,
        height: d,
        borderRadius: d / 2,
        borderWidth: RING_W,
        borderColor: color.accentText,
        // Turning, a gap shows it moves; still (reduced motion), the ring is whole.
        borderTopColor: reduced ? color.accentText : "transparent",
        transform: [{ rotate }]
      }}
    />
  )
}

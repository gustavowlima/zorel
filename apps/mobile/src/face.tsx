// An agent's face, as on the desktop (apps/desktop/src/ui/face.rs): a round in the agent's hue mixed into the raised tone and
// two eyes. Its state shows on it: working = a ring in the agent's hue 1.5 wide, 2.5 off the face (turning, unless reduced
// motion); waiting on you = an amber dot at the top right; done / failed = a green / red dot at the bottom right.
// Decorative: the row or header around it says who and what.
import type { Agent } from "@zorel/contracts"
import { useEffect } from "react"
import { View } from "react-native"
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated"
import { useReducedMotion } from "./motion.ts"
import { agentHues, color, mix } from "./theme.ts"

export type FaceState = "idle" | "working" | "waiting" | "done" | "failed"

// The agent's hue: its place among the agents of its project (global agents among the global ones), as the web does.
export const toneOf = (agent: Pick<Agent, "id" | "projectId">, agents: ReadonlyArray<Pick<Agent, "id" | "projectId">>) =>
  Math.max(0, agents.filter((a) => a.projectId === agent.projectId).findIndex((a) => a.id === agent.id))

const RING_GAP = 2.5
const RING_W = 1.5
// The desktop's halo (apps/desktop/src/theme/tokens.rs HALO_*): a disc 4 wider than the face, the hue at 14%, under a soft
// glow of the hue at 35%, 8 down, blur 28 (a shadow radius of 14 here).
const HALO_RING = 4
const HALO_GLOW_Y = 8
const HALO_GLOW_RADIUS = 14

// The dot a state puts on the face's right corner (desktop's face.rs): waiting at the top, done and failed at the bottom.
const MARKS: Partial<Record<FaceState, { color: "warning" | "success" | "danger"; place: { top: number } | { bottom: number } }>> = {
  waiting: { color: "warning", place: { top: -2 } },
  done: { color: "success", place: { bottom: -2 } },
  failed: { color: "danger", place: { bottom: -2 } }
}

// `glow`: the highlighted faces (the start, a decision's card, a chat's lead), as the desktop's `.glow(true)`. Lists never.
export function Face({ tone, size, state = "idle", glow = false }: { tone: number; size: number; state?: FaceState; glow?: boolean }) {
  const hue = agentHues[((tone % agentHues.length) + agentHues.length) % agentHues.length]!
  const eyeW = size * 0.12
  const eyeH = size * 0.3
  const dot = Math.max(10, Math.min(12, Math.round(size * 0.28)))
  const mark = MARKS[state]
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      {glow && <Halo size={size + HALO_RING * 2} hue={hue} />}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: mix(hue, color.raised, 0.26), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: size * 0.14 }}>
        {[0, 1].map((i) => (
          <View key={i} style={{ width: eyeW, height: eyeH, borderRadius: eyeW, backgroundColor: color.eye, marginTop: -size * 0.06 }} />
        ))}
      </View>
      {state === "working" && <Ring size={size} hue={hue} />}
      {mark && <View style={{ position: "absolute", right: -2, ...mark.place, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color[mark.color], borderWidth: 2, borderColor: color.canvas }} />}
    </View>
  )
}

// Behind the face, not over it: the disc and its glow. Android draws the elevation in black (the glow's hue is iOS only).
function Halo({ size, hue }: { size: number; hue: string }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: -HALO_RING,
        top: -HALO_RING,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: mix(hue, color.canvas, 0.14),
        shadowColor: hue,
        shadowOpacity: 0.35,
        shadowRadius: HALO_GLOW_RADIUS,
        shadowOffset: { width: 0, height: HALO_GLOW_Y },
        elevation: 6
      }}
    />
  )
}

function Ring({ size, hue }: { size: number; hue: string }) {
  const reduced = useReducedMotion()
  const turn = useSharedValue(0) // 0 to 1 per revolution, on the UI thread
  useEffect(() => {
    if (reduced) return
    turn.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(turn)
  }, [reduced, turn])
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }))
  const d = size + (RING_GAP + RING_W) * 2
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: -(RING_GAP + RING_W),
          top: -(RING_GAP + RING_W),
          width: d,
          height: d,
          borderRadius: d / 2,
          borderWidth: RING_W,
          borderColor: hue,
          // Turning, a gap shows it moves; still (reduced motion), the ring is whole.
          borderTopColor: reduced ? hue : "transparent"
        },
        spin
      ]}
    />
  )
}

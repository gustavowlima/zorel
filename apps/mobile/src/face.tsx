// An agent's avatar, as the web draws it: three concentric hexagon rings, some edges open, inside a hexagon of the agent's hue
// (20% over the canvas). The drawing comes from the agent's name (agent-rings in the contracts: the same name always draws the
// same); the ring tones are tints and shades of the one hue, never white. Working: the edges retract and draw again, outer
// ring first (still under reduced motion). Waiting on you: an amber dot at the corner. Decorative: the row around it says who.
import { AGENT_HUES, type Agent, geometry, ringsOf, vertex } from "@zorel/contracts"
import { useEffect, useMemo, useRef } from "react"
import { Animated, Easing, Platform, useColorScheme, View } from "react-native"
import Svg, { Line, Polygon } from "react-native-svg"
import { useReducedMotion } from "./motion"
import { agentHues, color, palette } from "./theme"

export type FaceState = "idle" | "working" | "waiting" | "done"

// The hue of an agent with no colour of its own, by its place in the team: the first six repeat, as on the desktop (hueColor).
export const hueAt = (position: number): string => agentHues[position % 6] ?? agentHues[0]

// A named or custom agent color wins over the positional hue.
export function toneOf(agent: Pick<Agent, "id" | "color">, agents: ReadonlyArray<Pick<Agent, "id">>) {
  if (agent.color?.startsWith("#")) return agent.color
  const named = AGENT_HUES.findIndex((hue) => hue === agent.color)
  const position = Math.max(0, agents.findIndex((a) => a.id === agent.id))
  return named >= 0 ? (agentHues[named] ?? agentHues[0]) : hueAt(position)
}

type Rgb = readonly [number, number, number]
const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb

/** `a` over `b`, `a` weighing `pct` percent, mixed in sRGB (CSS `color-mix(in srgb, a pct%, b)`), as "#rrggbb". */
export function mix(a: string, pct: number, b: string | Rgb): string {
  const from = rgb(a)
  const to = typeof b === "string" ? rgb(b) : b
  return `#${from.map((x, i) => Math.round((x * pct + (to[i] as number) * (100 - pct)) / 100).toString(16).padStart(2, "0")).join("")}`
}

/** The four ring tones of a hue (the web's zr-face-t0..t3) and the background hexagon's fill. */
export const tonesOf = (hue: string, canvas: string) => ({
  rings: [hue, mix(hue, 50, WHITE), mix(hue, 45, BLACK), mix(hue, 75, WHITE)] as const,
  back: mix(hue, 20, canvas)
})

const PERIOD = 4200 // ms, one retract-and-draw loop
const EASE = Easing.bezier(0.45, 0, 0.25, 1)
const STEPS = 48

// The web's keyframes: the offset goes 1 -> 0 (0..28%), holds at 0 (..72%), then 0 -> -1, in edge lengths.
const offsetAt = (p: number) => (p < 0.28 ? 1 - EASE(p / 0.28) : p <= 0.72 ? 0 : -EASE((p - 0.72) / 0.28))

/** One edge's dash offset along the shared 0..1 clock: the same keyframes started `delay` (a fraction of the period) late. */
function offsetRange(delay: number, length: number) {
  const points = new Map<number, number>()
  const at = (c: number, p: number) => points.set(c, offsetAt(p % 1) * length)
  for (let i = 0; i < STEPS; i++) at((delay + i / STEPS) % 1, i / STEPS)
  at((delay + 1 - 1e-4) % 1, 1 - 1e-4) // the last instant before the line starts over
  at(0, (1 - delay) % 1)
  at(1, (1 - delay) % 1)
  const sorted = [...points].sort((x, y) => x[0] - y[0])
  return { inputRange: sorted.map(([c]) => c), outputRange: sorted.map(([, v]) => v) }
}

const AnimatedLine = Animated.createAnimatedComponent(Line)

const hexPoints = (r: number) => Array.from({ length: 6 }, (_, j) => vertex(j, r).join(",")).join(" ")

export function Face({ name, tone, size, state = "idle" }: { name: string; tone: string | 0; size: number; state?: FaceState }) {
  const hue = tone || agentHues[0]
  const scheme = useColorScheme()
  const canvas = palette[Platform.OS === "ios" && scheme === "light" ? "light" : "dark"].canvas
  const reduced = useReducedMotion()
  const working = state === "working" && !reduced
  const clock = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!working) return
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: PERIOD, easing: Easing.linear, useNativeDriver: false }))
    loop.start()
    return () => {
      loop.stop()
      clock.setValue(0)
    }
  }, [working, clock])
  const { radii, width, back, corner } = geometry(size)
  const tones = useMemo(() => tonesOf(hue, canvas), [hue, canvas])
  const rings = useMemo(() => ringsOf(name.trim() || "agent"), [name])
  // Built once per drawing: the animated edges each hold an interpolation of the shared clock.
  const edges = useMemo(
    () =>
      radii.map((r, k) =>
        (rings[k]?.edges ?? []).map((on, j) => {
          if (!on) return null
          const [x1, y1] = vertex(j, r)
          const [x2, y2] = vertex((j + 1) % 6, r)
          const line = { x1, y1, x2, y2, stroke: tones.rings[rings[k]?.tone ?? 0] ?? hue, strokeWidth: width, strokeLinecap: "round" as const }
          // A regular hexagon's side is its radius: the dash is one edge long.
          return working ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the rings and their edges are a fixed geometry that never reorders
            <AnimatedLine key={`${k}-${j}`} {...line} strokeDasharray={[r, r]} strokeDashoffset={clock.interpolate(offsetRange((k * 0.35 + j * 0.07) / (PERIOD / 1000), r))} />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: the rings and their edges are a fixed geometry that never reorders
            <Line key={`${k}-${j}`} {...line} />
          )
        })
      ),
    [radii, rings, tones, hue, width, working, clock]
  )
  const dot = Math.max(10, Math.min(12, Math.round(size * 0.28)))
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Svg viewBox="0 0 100 100" width={size} height={size}>
        <Polygon points={hexPoints(back)} fill={tones.back} stroke={tones.back} strokeWidth={corner * 2} strokeLinejoin="round" />
        {edges}
      </Svg>
      {state === "waiting" && <View style={{ position: "absolute", right: -2, top: -2, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color.warning, borderWidth: 2, borderColor: color.canvas }} />}
    </View>
  )
}

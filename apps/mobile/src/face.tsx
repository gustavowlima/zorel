// An agent's avatar, as the web draws it (@zorel/ui/face): a rounded square tinted with the agent's hue, a hairline of it
// inside, and two eyes whose shape comes from the name. Working: the eyes look aside and blink (still under reduced motion).
// Waiting on you: an amber dot at the corner. Decorative: the row around it says who.
import { AGENT_HUES, type Agent } from "@zorel/contracts"
import { EYES, eyesOf, faceBox } from "@zorel/ui/face"
import { useEffect, useRef } from "react"
import { Animated, Easing, Platform, useColorScheme, View } from "react-native"
import Svg, { Path, Rect } from "react-native-svg"
import { useReducedMotion } from "./motion"
import { agentHues, color, palette } from "./theme"

export type FaceState = "idle" | "working" | "waiting" | "done"

// The hue of an agent with no colour of its own, by its place in the team: the first six repeat, as on the desktop (hueColor).
export const hueAt = (position: number): string => agentHues[position % 6] ?? agentHues[0]

/** A colour someone picked, for an agent or a project's folder: a named hue or a #rrggbb of its own. */
export const pickedColor = (picked: string | null | undefined): string | undefined => (picked?.startsWith("#") ? picked : agentHues[AGENT_HUES.findIndex((hue) => hue === picked)])

// A named or custom agent color wins over the positional hue.
export function toneOf(agent: Pick<Agent, "id" | "color">, agents: ReadonlyArray<Pick<Agent, "id">>) {
  return pickedColor(agent.color) ?? hueAt(Math.max(0, agents.findIndex((a) => a.id === agent.id)))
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

const PERIOD = 4200 // ms, one look aside and blink

export function Face({ name, tone, size, state = "idle" }: { name: string; tone: string | 0; size: number; state?: FaceState }) {
  const hue = tone || agentHues[0]
  const scheme = useColorScheme()
  // On the iPhone's light surfaces the tint sits over the canvas and the eyes darken instead of lightening.
  const light = Platform.OS === "ios" && scheme === "light"
  const ink = mix(hue, 70, light ? BLACK : WHITE)
  const reduced = useReducedMotion()
  const working = state === "working" && !reduced
  const clock = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!working) return
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: PERIOD, easing: Easing.linear, useNativeDriver: true }))
    loop.start()
    return () => {
      loop.stop()
      clock.setValue(0)
    }
  }, [working, clock])
  const shape = eyesOf(name.trim() || "agent")
  const eyes = EYES[shape]
  const box = faceBox(size)
  const aside = (1.8 / Number(box.split(" ")[2])) * size
  const line = size < 20 ? 20 / size : 24 / size // one px, in the box's units
  const inset = size < 20 ? 2 : 0
  const dot = Math.max(10, Math.min(12, Math.round(size * 0.28)))
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Svg viewBox={box} width={size} height={size}>
        <Rect x={inset + line / 2} y={inset + line / 2} width={24 - 2 * inset - line} height={24 - 2 * inset - line} rx={(24 - 2 * inset) * 0.3 - line / 2} fill={mix(hue, 20, light ? palette.light.canvas : "#1a1a1a")} stroke={hue} strokeOpacity={0.34} strokeWidth={line} />
      </Svg>
      <Animated.View
        style={{
          position: "absolute",
          width: size,
          height: size,
          transform: [
            { translateX: clock.interpolate({ inputRange: [0, 0.36, 0.44, 0.6, 0.68, 1], outputRange: [0, 0, aside, aside, 0, 0] }) },
            { scaleY: clock.interpolate({ inputRange: [0, 0.82, 0.86, 0.9, 1], outputRange: [1, 1, 0.15, 1, 1] }) }
          ]
        }}
      >
        <Svg viewBox={box} width={size} height={size}>
          {"path" in eyes ? <Path d={eyes.path} fill="none" stroke={ink} strokeWidth={eyes.stroke} strokeLinecap="round" /> : eyes.rects.map((eye) => <Rect key={eye.x} {...eye} fill={ink} />)}
        </Svg>
      </Animated.View>
      {state === "waiting" && <View style={{ position: "absolute", right: -2, top: -2, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color.warning, borderWidth: 2, borderColor: color.canvas }} />}
    </View>
  )
}

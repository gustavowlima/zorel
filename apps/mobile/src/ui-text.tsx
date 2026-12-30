// The phone's text on the one scale (theme.ts), the monospace face and the View ref type.
import type { ComponentRef } from "react"
import { Platform, Text, type TextProps, type View } from "react-native"
import { color, type, weight } from "./theme"

// Code, paths, addresses and the terminal: the system's monospace.
export const MONO = Platform.select({ ios: "Menlo", default: "monospace" })

// A View's instance (React Native 0.88 types it as a host element), for refs that measure or focus it.
export type ViewRef = ComponentRef<typeof View>

export type Tone = "text" | "secondary" | "muted" | "dim" | "accentText" | "warning" | "success" | "danger" | "onPrimary" | "now"

export function T({ kind = "body", strong, tone = "text", style, ...rest }: TextProps & { kind?: keyof typeof type; strong?: keyof typeof weight; tone?: Tone }) {
  return <Text {...rest} style={[type[kind], { color: color[tone], fontWeight: weight[strong ?? "regular"] }, style]} />
}

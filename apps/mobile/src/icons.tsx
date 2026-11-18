// The few glyphs the phone draws, made of views (no icon font or SVG library to install). Decorative: the control
// around each one carries its name for the screen reader.
import { View } from "react-native"
import { color as palette } from "./theme.ts"

type Glyph = { size?: number; color?: string }

// A chevron: two strokes of a square's corner, turned to point the way.
const TURN = { left: "45deg", right: "-135deg", up: "135deg", down: "-45deg" } as const
export function Chevron({ size = 16, color = palette.text, direction = "left" }: Glyph & { direction?: keyof typeof TURN }) {
  const arm = Math.round(size * 0.5)
  const stroke = Math.max(1.5, size / 9)
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: arm, height: arm, borderLeftWidth: stroke, borderBottomWidth: stroke, borderColor: color, transform: [{ translateX: direction === "left" ? arm * 0.3 : direction === "right" ? -arm * 0.3 : 0 }, { translateY: direction === "up" ? arm * 0.3 : direction === "down" ? -arm * 0.3 : 0 }, { rotate: TURN[direction] }] }} />
    </View>
  )
}

// Send: an arrow up (a stem and a chevron).
export function ArrowUp({ size = 18, color = palette.onAccent }: Glyph) {
  const stroke = Math.max(2, size / 8)
  return (
    <View style={{ width: size, height: size, alignItems: "center" }}>
      <View style={{ position: "absolute", top: size * 0.12, width: size * 0.5, height: size * 0.5, borderLeftWidth: stroke, borderTopWidth: stroke, borderColor: color, transform: [{ rotate: "45deg" }] }} />
      <View style={{ position: "absolute", top: size * 0.14, bottom: size * 0.08, width: stroke, backgroundColor: color, borderRadius: stroke }} />
    </View>
  )
}

// Stop: a rounded square.
export function StopSquare({ size = 14, color = palette.onAccent }: Glyph) {
  return <View style={{ width: size, height: size, borderRadius: size / 5, backgroundColor: color }} />
}

// Done: a check (two strokes of a turned corner).
export function Check({ size = 14, color = palette.success }: Glyph) {
  const stroke = Math.max(1.5, size / 7)
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: size * 0.55, height: size * 0.32, borderLeftWidth: stroke, borderBottomWidth: stroke, borderColor: color, transform: [{ translateY: -size * 0.08 }, { rotate: "-45deg" }] }} />
    </View>
  )
}

// More (•••): three dots in a row.
export function Dots({ size = 18, color = palette.text }: Glyph) {
  const dot = Math.max(3, Math.round(size / 6))
  return (
    <View style={{ width: size, height: size, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: dot / 2 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      ))}
    </View>
  )
}

// A dot of state (waiting, unread, connected).
export function Dot({ size = 8, color = palette.accent }: Glyph) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
}

// The menu: three lines, the top, the middle and the bottom.
export function MenuLines({ size = 18, color = palette.text }: Glyph) {
  const stroke = Math.max(1.6, size / 11)
  return (
    <View style={{ width: size, height: size, justifyContent: "space-between", paddingVertical: size * 0.22 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: size, height: stroke, borderRadius: stroke, backgroundColor: color }} />
      ))}
    </View>
  )
}

// The sidebar, as the desktop draws it (PanelLeft): a rounded frame with a column on the left.
export function PanelLeft({ size = 18, color = palette.text }: Glyph) {
  const stroke = Math.max(1.5, size / 12)
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.22, borderWidth: stroke, borderColor: color }}>
      <View style={{ position: "absolute", left: size * 0.36, top: 0, bottom: 0, width: stroke, backgroundColor: color }} />
    </View>
  )
}

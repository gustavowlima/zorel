// The few glyphs the phone draws, made of views (no icon font or SVG library to install). Decorative: the control
// around each one carries its name for the screen reader.
import { StyleSheet, View } from "react-native"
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

// Plus (+): two bars.
export function Plus({ size = 18, color = palette.text }: Glyph) {
  const stroke = Math.max(1.8, size / 9)
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ position: "absolute", width: size * 0.78, height: stroke, borderRadius: stroke, backgroundColor: color }} />
      <View style={{ position: "absolute", width: stroke, height: size * 0.78, borderRadius: stroke, backgroundColor: color }} />
    </View>
  )
}

// A close cross: the plus turned 45 degrees.
export function Close({ size = 18, color = palette.text }: Glyph) {
  return (
    <View style={{ transform: [{ rotate: "45deg" }] }}>
      <Plus size={size} color={color} />
    </View>
  )
}

// The menu's places (frame 03), outline glyphs of 18 drawn with views: a stroke of size/10, in the given colour.
const line = (size: number) => Math.max(1.5, size / 10)
const box = (size: number) => ({ width: size, height: size, alignItems: "center" as const, justifyContent: "center" as const })

export function HomeGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ position: "absolute", top: size * 0.16, width: size * 0.56, height: size * 0.56, borderLeftWidth: s, borderTopWidth: s, borderColor: color, borderTopLeftRadius: s, transform: [{ rotate: "45deg" }] }} />
      <View style={{ position: "absolute", bottom: size * 0.1, width: size * 0.62, height: size * 0.44, borderWidth: s, borderTopWidth: 0, borderColor: color, borderBottomLeftRadius: s, borderBottomRightRadius: s }} />
    </View>
  )
}

export function InboxGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.86, height: size * 0.7, borderWidth: s, borderColor: color, borderRadius: size * 0.14, alignItems: "center", justifyContent: "flex-end" }}>
        <View style={{ width: size * 0.36, height: size * 0.2, borderWidth: s, borderBottomWidth: 0, borderColor: color, marginBottom: size * 0.16, transform: [{ scaleY: -1 }] }} />
      </View>
    </View>
  )
}

export function BubbleGlyph({ size = 18, color = palette.secondary }: Glyph) {
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.84, height: size * 0.78, borderWidth: line(size), borderColor: color, borderRadius: size, borderBottomLeftRadius: size * 0.1 }} />
    </View>
  )
}

export function CompassGlyph({ size = 18, color = palette.secondary }: Glyph) {
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.86, height: size * 0.86, borderWidth: line(size), borderColor: color, borderRadius: size }} />
      <View style={{ position: "absolute", width: size * 0.26, height: size * 0.26, backgroundColor: color, transform: [{ rotate: "45deg" }, { scaleX: 0.55 }] }} />
    </View>
  )
}

export function AgentGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  const eye = Math.max(2, size * 0.12)
  return (
    <View style={box(size)}>
      <View style={{ position: "absolute", top: size * 0.06, width: s, height: size * 0.2, backgroundColor: color }} />
      <View style={{ marginTop: size * 0.2, width: size * 0.8, height: size * 0.62, borderWidth: s, borderColor: color, borderRadius: size * 0.16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: size * 0.2 }}>
        <View style={{ width: eye, height: eye * 1.4, borderRadius: eye, backgroundColor: color }} />
        <View style={{ width: eye, height: eye * 1.4, borderRadius: eye, backgroundColor: color }} />
      </View>
    </View>
  )
}

export function ClockGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.86, height: size * 0.86, borderWidth: s, borderColor: color, borderRadius: size }} />
      <View style={{ position: "absolute", width: s, height: size * 0.26, backgroundColor: color, transform: [{ translateY: -size * 0.12 }] }} />
      <View style={{ position: "absolute", width: size * 0.2, height: s, backgroundColor: color, transform: [{ translateX: size * 0.1 }] }} />
    </View>
  )
}

// Agenda: a page with a bar across the top.
export function CalendarGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.86, height: size * 0.8, borderWidth: s, borderColor: color, borderRadius: size * 0.16 }} />
      <View style={{ position: "absolute", width: size * 0.86, height: s, backgroundColor: color, transform: [{ translateY: -size * 0.14 }] }} />
    </View>
  )
}

// Memory: two lobes side by side, split down the middle.
export function MemoryGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  const lobe = { width: size * 0.44, height: size * 0.8, borderWidth: s, borderColor: color }
  return (
    <View style={[box(size), { flexDirection: "row" }]}>
      <View style={[lobe, { borderTopLeftRadius: size, borderBottomLeftRadius: size, borderTopRightRadius: s, borderBottomRightRadius: s }]} />
      <View style={[lobe, { borderLeftWidth: 0, borderTopRightRadius: size, borderBottomRightRadius: size }]} />
    </View>
  )
}

// A project: a folder with its tab.
export function FolderGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ position: "absolute", top: size * 0.2, left: size * 0.1, width: size * 0.38, height: size * 0.2, borderWidth: s, borderBottomWidth: 0, borderColor: color, borderTopLeftRadius: s, borderTopRightRadius: s }} />
      <View style={{ position: "absolute", top: size * 0.3, left: size * 0.1, width: size * 0.8, height: size * 0.5, borderWidth: s, borderColor: color, borderRadius: s }} />
    </View>
  )
}

export function GearGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <View style={{ width: size * 0.86, height: size * 0.86, borderWidth: s * 1.6, borderColor: color, borderStyle: "dashed", borderRadius: size }} />
      <View style={{ position: "absolute", width: size * 0.36, height: size * 0.36, borderWidth: s, borderColor: color, borderRadius: size }} />
    </View>
  )
}

// A warning mark: a ring with an exclamation mark, in the amber of "waiting on you".
// Paused: two bars (where agents stopped handing work on).
export function PauseGlyph({ size = 14, color = palette.secondary }: Glyph) {
  const bar = { width: line(size), height: size * 0.6, borderRadius: 1, backgroundColor: color }
  return (
    <View style={[box(size), { flexDirection: "row", gap: size * 0.2 }]}>
      <View style={bar} />
      <View style={bar} />
    </View>
  )
}

export function AlertGlyph() {
  return (
    <View style={styles.alert}>
      <View style={styles.alertBar} />
      <View style={styles.alertDot} />
    </View>
  )
}

const styles = StyleSheet.create({
  alert: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: palette.warning, alignItems: "center", justifyContent: "center", gap: 1 },
  alertBar: { width: 1.5, height: 4, borderRadius: 1, backgroundColor: palette.warning },
  alertDot: { width: 1.5, height: 1.5, borderRadius: 1, backgroundColor: palette.warning }
})

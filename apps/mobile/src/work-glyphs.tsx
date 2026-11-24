// The glyphs of Trabalho, the terminal and the browser (frames 07–09), drawn with views like icons.tsx (no SVG
// library): a branch, a file, a pull request, a lock, a prompt, the agent's pointer; and the 28 tile a row's glyph
// sits on. Decorative: the row or control around each one carries its name for the screen reader.
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { color as palette, radius, space } from "./theme.ts"

type Glyph = { size?: number; color?: string }
const line = (size: number) => Math.max(1.5, size / 10)
const box = (size: number) => ({ width: size, height: size })

// A row's glyph tile (frame 07's .ic): 28, the faint fill, or a soft tint with its ink.
export const TILE = space.xxl + space.xs
export function Tile({ children, tint = palette.fillFaint }: { children: ReactNode; tint?: string }) {
  return <View style={[styles.tile, { backgroundColor: tint }]}>{children}</View>
}

function Ring({ size, at, color }: { size: number; at: { left: number; top: number }; color: string }) {
  const d = size * 0.3
  return <View style={{ position: "absolute", ...at, width: d, height: d, borderRadius: d, borderWidth: line(size), borderColor: color }} />
}

// A branch: two commits on a line and one off to the side.
export function BranchGlyph({ size = 15, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <Ring size={size} color={color} at={{ left: 0, top: 0 }} />
      <Ring size={size} color={color} at={{ left: 0, top: size * 0.7 }} />
      <Ring size={size} color={color} at={{ left: size * 0.7, top: size * 0.12 }} />
      <View style={{ position: "absolute", left: size * 0.15 - s / 2, top: size * 0.3, width: s, height: size * 0.4, backgroundColor: color }} />
      <View style={{ position: "absolute", left: size * 0.15 - s / 2, top: size * 0.42, width: size * 0.7, height: size * 0.3, borderRightWidth: s, borderBottomWidth: s, borderColor: color, borderBottomRightRadius: size * 0.3 }} />
    </View>
  )
}

// A pull request: two ends joined into one.
export function PrGlyph({ size = 15, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={box(size)}>
      <Ring size={size} color={color} at={{ left: 0, top: 0 }} />
      <Ring size={size} color={color} at={{ left: 0, top: size * 0.7 }} />
      <Ring size={size} color={color} at={{ left: size * 0.7, top: size * 0.7 }} />
      <View style={{ position: "absolute", left: size * 0.15 - s / 2, top: size * 0.3, width: s, height: size * 0.4, backgroundColor: color }} />
      <View style={{ position: "absolute", left: size * 0.45, top: size * 0.1, width: size * 0.4, height: size * 0.6, borderTopWidth: s, borderRightWidth: s, borderColor: color, borderTopRightRadius: size * 0.25 }} />
    </View>
  )
}

// A file: a page with a folded corner.
export function FileGlyph({ size = 15, color = palette.secondary }: Glyph) {
  const s = line(size)
  return (
    <View style={[box(size), styles.center]}>
      <View style={{ width: size * 0.7, height: size * 0.86, borderWidth: s, borderColor: color, borderRadius: s, borderTopRightRadius: size * 0.28 }} />
    </View>
  )
}

// A lock: the shackle over the body (the address bar).
export function LockGlyph({ size = 13, color = palette.muted }: Glyph) {
  const s = line(size)
  return (
    <View style={[box(size), styles.center]}>
      <View style={{ width: size * 0.5, height: size * 0.5, marginBottom: -size * 0.08, borderWidth: s, borderBottomWidth: 0, borderColor: color, borderTopLeftRadius: size, borderTopRightRadius: size }} />
      <View style={{ width: size * 0.74, height: size * 0.44, borderRadius: s, backgroundColor: color }} />
    </View>
  )
}

// A prompt (>_): Trabalho's way to the terminal.
export function PromptGlyph({ size = 18, color = palette.secondary }: Glyph) {
  const s = Math.max(1.8, size / 9)
  return (
    <View style={box(size)}>
      <View style={{ position: "absolute", left: size * 0.12, top: size * 0.3, width: size * 0.34, height: size * 0.34, borderRightWidth: s, borderBottomWidth: s, borderColor: color, transform: [{ rotate: "-45deg" }] }} />
      <View style={{ position: "absolute", left: size * 0.52, bottom: size * 0.2, width: size * 0.38, height: s, borderRadius: s, backgroundColor: color }} />
    </View>
  )
}

// The agent's pointer in the browser: an arrow head (a right triangle pointing up-left) in the agent's hue, edged in
// white (a larger white one behind).
const corner = (side: number, ink: string, at: number) => ({ position: "absolute" as const, left: at, top: at, width: 0, height: 0, borderTopWidth: side, borderRightWidth: side, borderTopColor: ink, borderRightColor: "transparent" })
export function PointerGlyph({ size = 18, color = palette.accent }: Glyph) {
  const edge = 1.5
  return (
    <View style={box(size)}>
      <View style={corner(size * 0.8, palette.onAccent, 0)} />
      <View style={corner(size * 0.8 - edge * 3, color, edge)} />
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  tile: { width: TILE, height: TILE, borderRadius: radius.control - space.xs + 1, alignItems: "center", justifyContent: "center" }
})

// A ring with a short handle to the bottom right.
export function SearchGlyph({ size = 16, color = palette.dim }: Glyph) {
  const ring = size * 0.68
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <View style={{ width: ring, height: ring, borderRadius: ring / 2, borderWidth: line(size), borderColor: color }} />
      <View
        style={{
          position: "absolute",
          right: size * 0.02,
          bottom: size * 0.1,
          width: size * 0.36,
          height: line(size),
          borderRadius: line(size),
          backgroundColor: color,
          transform: [{ rotate: "45deg" }]
        }}
      />
    </View>
  )
}

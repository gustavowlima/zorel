// Two glyphs Conectar and Recentes need (frames 01, 05) that icons.tsx doesn't have yet: a magnifier and a padlock,
// made of views like the rest. Decorative: the control or line beside each one carries the words.
// TODO(foundation): move into icons.tsx with the other glyphs.
import { View } from "react-native"
import { color as palette } from "./theme.ts"

type Glyph = { size?: number; color?: string }
const stroke = (size: number) => Math.max(1.5, size / 9)

// A ring with a short handle to the bottom right.
export function SearchGlyph({ size = 16, color = palette.dim }: Glyph) {
  const ring = size * 0.68
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <View style={{ width: ring, height: ring, borderRadius: ring / 2, borderWidth: stroke(size), borderColor: color }} />
      <View
        style={{
          position: "absolute",
          right: size * 0.02,
          bottom: size * 0.1,
          width: size * 0.36,
          height: stroke(size),
          borderRadius: stroke(size),
          backgroundColor: color,
          transform: [{ rotate: "45deg" }]
        }}
      />
    </View>
  )
}

// A shackle over a body.
export function LockGlyph({ size = 12, color = palette.dim }: Glyph) {
  const w = stroke(size)
  return (
    <View accessible={false} style={{ width: size, height: size, alignItems: "center" }}>
      <View style={{ width: size * 0.56, height: size * 0.5, borderWidth: w, borderBottomWidth: 0, borderColor: color, borderTopLeftRadius: size, borderTopRightRadius: size }} />
      <View style={{ width: size * 0.84, height: size * 0.5, borderRadius: size * 0.14, backgroundColor: color }} />
    </View>
  )
}

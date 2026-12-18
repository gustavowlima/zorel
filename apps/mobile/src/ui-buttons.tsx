import type { ColorValue } from "react-native"
// The phone's buttons (the canvas's DeskButton and the round icon button). Every one has a role and a name for the
// screen reader; nothing is smaller than 44.
import type { ReactNode } from "react"
import { ActivityIndicator, Animated, Pressable } from "react-native"
import { usePressScale } from "./motion"
import { color, size } from "./theme"
import { T, type Tone } from "./ui-text"
import { styles } from "./ui-styles"

// DeskButton: primary is the one solid blue action of a screen; secondary the tonal fill; ghost text only (text-2);
// link a blue text action; danger the destructive one in red text. Always a pill; main 50 high, compact (a card's) 40.
type Variant = "primary" | "secondary" | "ghost" | "link" | "danger"
const BUTTON: Record<Variant, { fill?: ColorValue; ink: Tone }> = {
  primary: { fill: color.accent, ink: "onAccent" },
  secondary: { fill: color.control, ink: "text" },
  ghost: { ink: "secondary" },
  link: { ink: "accentText" },
  danger: { ink: "danger" }
}
type ButtonProps = {
  label: string
  onPress: () => void
  variant?: Variant
  compact?: boolean // a card's button (40) instead of a main one (50)
  busy?: boolean
  disabled?: boolean
  hint?: string // read after the name (what will happen)
  icon?: ReactNode // a 16 glyph before the label
  grow?: boolean // fill the row (two buttons side by side in a card)
}
export function Button({ label, onPress, variant = "primary", compact = false, busy = false, disabled = false, hint, icon, grow = false }: ButtonProps) {
  const off = disabled || busy
  const { fill, ink } = BUTTON[variant]
  const press = usePressScale()
  return (
    <Animated.View style={[press.style, grow && styles.grow]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        hitSlop={compact ? (size.touch - size.cardButton) / 2 : undefined}
        style={({ pressed }) => [styles.button, { minHeight: compact ? size.cardButton : size.button, backgroundColor: fill }, { opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator color={color[ink]} />
        ) : (
          <>
            {icon}
            <T kind="lead" strong={variant === "primary" ? "semibold" : "medium"} tone={ink}>
              {label}
            </T>
          </>
        )}
      </Pressable>
    </Animated.View>
  )
}

// A round icon-only button (the composer's +, a row's ⋯): 36 visible, 44 to touch, ghost or the tonal fill.
export function IconButton({ label, onPress, children, filled = false, disabled = false }: { label: string; onPress: () => void; children: ReactNode; filled?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={(size.touch - size.send) / 2}
      style={({ pressed }) => [styles.iconButton, filled && { backgroundColor: color.control }, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
    >
      {children}
    </Pressable>
  )
}

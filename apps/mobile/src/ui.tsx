// The phone's shared pieces, on theme.ts only: text on the one scale, buttons, a field, a notice, a sheet, skeleton
// rows and an empty state. Every pressable has a role and a name for the screen reader; nothing is smaller than 44.
import { type ComponentRef, type ReactNode, useEffect, useState } from "react"
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, type TextProps, TextInput, type TextInputProps, View } from "react-native"
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { t } from "@zorel/i18n"
import { useReducedMotion } from "./motion.ts"
import { color, face, margin, radius, size, space, type, weight } from "./theme.ts"

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

// Code, paths, addresses and the terminal: the system's monospace.
export const MONO = Platform.select({ ios: "Menlo", default: "monospace" })

// A View's instance (React Native 0.88 types it as a host element), for refs that measure or focus it.
export type ViewRef = ComponentRef<typeof View>

type Tone = "text" | "secondary" | "muted" | "dim" | "accentText" | "warning" | "success" | "danger" | "onAccent"

export function T({ kind = "body", strong, tone = "text", style, ...rest }: TextProps & { kind?: keyof typeof type; strong?: keyof typeof weight; tone?: Tone }) {
  return <Text {...rest} style={[type[kind], { color: color[tone], fontWeight: weight[strong ?? "regular"] }, style]} />
}

type ButtonProps = {
  label: string
  onPress: () => void
  variant?: "primary" | "secondary" | "link"
  compact?: boolean // a card's button (44, radius 12) instead of a main one (50, radius 14)
  busy?: boolean
  disabled?: boolean
  hint?: string // read after the name (what will happen)
}
export function Button({ label, onPress, variant = "primary", compact = false, busy = false, disabled = false, hint }: ButtonProps) {
  const off = disabled || busy
  const ink: Tone = variant === "primary" ? "onAccent" : variant === "link" ? "accentText" : "text"
  const reduced = useReducedMotion()
  const scale = useSharedValue(1)
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  // A press settles the button to 97% in 100 ms and back in 150 ms; reduced motion keeps it still.
  const press = (down: boolean) => {
    if (!reduced) scale.value = withTiming(down ? 0.97 : 1, { duration: down ? 100 : 150 })
  }
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      onPressIn={() => press(true)}
      onPressOut={() => press(false)}
      style={[
        styles.button,
        variant !== "link" && { minHeight: compact ? size.cardButton : size.button, borderRadius: compact ? radius.control : radius.button },
        variant === "primary" && { backgroundColor: color.accent },
        variant === "secondary" && { backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
        { opacity: disabled ? 0.45 : 1 },
        pressStyle
      ]}
    >
      {busy ? <ActivityIndicator color={color[ink]} /> : <T kind="lead" strong="semibold" tone={ink}>{label}</T>}
    </AnimatedPressable>
  )
}

// A way in, as a card: what it is and where to find it ("Scan the QR on the computer · On the computer: Settings › Phone").
export function Choice({ title, hint, onPress, main = false, icon }: { title: string; hint: string; onPress: () => void; main?: boolean; icon?: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${hint}`}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, main && { backgroundColor: color.accent, borderColor: color.accent }, { opacity: pressed ? 0.85 : 1 }]}
    >
      {icon}
      <View style={styles.grow}>
        <T kind="lead" strong="semibold" tone={main ? "onAccent" : "text"}>
          {title}
        </T>
        <T kind="small" tone={main ? "onAccent" : "muted"}>
          {hint}
        </T>
      </View>
    </Pressable>
  )
}

type FieldProps = Omit<TextInputProps, "style" | "placeholderTextColor"> & { label: string; error?: string | undefined; hint?: string | undefined }
export function Field({ label, error, hint, ...input }: FieldProps) {
  return (
    <View style={styles.field}>
      <T kind="lead" strong="medium" tone={error ? "danger" : "secondary"}>
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={color.muted}
        selectionColor={color.accent}
        style={[styles.input, type.body, error ? { borderColor: color.danger, borderWidth: 1.5 } : null]}
        {...input}
      />
      {error ? (
        <T kind="small" tone="danger">
          {error}
        </T>
      ) : hint ? (
        <T kind="small" tone="muted">
          {hint}
        </T>
      ) : null}
    </View>
  )
}

// A notice at the top of a screen: offline, reconnecting, a refused code. Read out as it appears. Opaque (n6), so
// "Reduce transparency" needs nothing more.
export function Notice({ text, tone = "warning", action }: { text: string; tone?: "warning" | "danger" | "info"; action?: { label: string; onPress: () => void } | undefined }) {
  const ink = tone === "danger" ? color.danger : tone === "warning" ? color.warning : color.accentText
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.notice, { borderColor: ink }]}>
      <View style={[styles.noticeDot, { backgroundColor: ink }]} />
      <T kind="body" tone="secondary" style={styles.grow}>
        {text}
      </T>
      {action && (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={space.m} style={styles.noticeAction}>
          <T kind="body" strong="semibold" tone="accentText">
            {action.label}
          </T>
        </Pressable>
      )}
    </View>
  )
}

// A sheet from the bottom: the screen behind dims, a tap outside or the Android Back closes it, focus stays inside.
// The sheet's motion: a spring in (it carries the open's momentum), a short timed exit. Reduced motion: a quick fade, no travel.
const SHEET_IN = { duration: 300, dampingRatio: 0.8 }
const SHEET_OUT = { duration: 220, easing: Easing.bezier(0.23, 1, 0.32, 1) }

export function Sheet({ open, onClose, title, closeLabel, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  // The Modal stays mounted until the exit has finished, so the sheet can leave the way it came.
  const [mounted, setMounted] = useState(open)
  const progress = useSharedValue(0) // 0 hidden, 1 shown
  const height = useSharedValue(800) // the sheet's own height, measured on layout: it leaves the screen whatever its size
  useEffect(() => {
    if (open) {
      setMounted(true)
      progress.value = reduced ? withTiming(1, { duration: 120 }) : withSpring(1, SHEET_IN)
    } else {
      progress.value = withTiming(0, { duration: reduced ? 120 : SHEET_OUT.duration, easing: SHEET_OUT.easing }, (finished) => {
        if (finished) scheduleOnRN(setMounted, false)
      })
    }
  }, [open, reduced, progress])
  const travel = reduced ? 0 : 1
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }))
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - progress.value) * height.value * travel }] }))
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[styles.sheetBack, backdropStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={StyleSheet.absoluteFill} />
        <Animated.View
          accessibilityViewIsModal
          onLayout={(e) => {
            height.value = e.nativeEvent.layout.height
          }}
          style={[styles.sheet, { paddingBottom: insets.bottom + space.l }, sheetStyle]}
        >
          <View style={styles.grabber} />
          <T kind="title" strong="semibold" accessibilityRole="header">
            {title}
          </T>
          {children}
        </Animated.View>
      </Animated.View>
    </Modal>
  )
}

// Loading rows: still blocks where the rows will be (no pulse, so reduced motion needs nothing more).
export function SkeletonRows({ count, label }: { count: number; label: string }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="progressbar" style={{ gap: space.xl, paddingHorizontal: margin.list, paddingTop: space.l }}>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders with no identity
        <View key={i} style={styles.skeletonRow}>
          <View style={styles.skeletonFace} />
          <View style={[styles.grow, { gap: space.s }]}>
            <View style={[styles.skeletonLine, { width: "55%" }]} />
            <View style={[styles.skeletonLine, { width: "85%" }]} />
          </View>
        </View>
      ))}
    </View>
  )
}

// Tabs inside an open screen (design spec M4–M6 §0.5): a segmented control 36 high, radius 10, on the control tone; at
// most 4 one-word segments. Read as "{name}, tab {i} of {n}".
export function Segments<K extends string>({ items, value, onChange }: { items: ReadonlyArray<{ readonly id: K; readonly label: string }>; value: K; onChange: (k: K) => void }) {
  return (
    <View accessibilityRole="tablist" style={styles.segments}>
      {items.map((it, i) => {
        const on = it.id === value
        return (
          <Pressable
            key={it.id}
            accessibilityRole="tab"
            accessibilityLabel={t("mobile.tabOf", { name: it.label, n: i + 1, count: items.length })}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(it.id)}
            hitSlop={(size.touch - SEGMENT_H) / 2}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <T kind="small" strong={on ? "semibold" : "medium"} tone={on ? "text" : "secondary"}>
              {it.label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}
const SEGMENT_H = 36

export function Empty({ title, body, children }: { title: string; body?: string | undefined; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <T kind="title" strong="semibold" accessibilityRole="header" style={styles.center}>
        {title}
      </T>
      {body ? (
        <T kind="body" tone="muted" style={styles.center}>
          {body}
        </T>
      ) : null}
      {children}
    </View>
  )
}

export const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  button: { minHeight: size.touch, paddingHorizontal: space.xl, alignItems: "center", justifyContent: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.touch, padding: space.l, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
  field: { gap: space.s },
  // A fixed height and no vertical padding: the single line sits in the middle of the field, on iOS and Android alike.
  input: { height: size.field, paddingVertical: 0, textAlignVertical: "center", borderRadius: radius.control, paddingHorizontal: space.l, backgroundColor: color.raised, color: color.text, borderWidth: 1, borderColor: color.borderStrong },
  notice: { flexDirection: "row", alignItems: "center", gap: space.m, marginHorizontal: margin.card, marginVertical: space.s, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.button, borderWidth: 1, backgroundColor: color.float },
  noticeDot: { width: space.s, height: space.s, borderRadius: space.xs },
  noticeAction: { minHeight: size.touch, justifyContent: "center" },
  sheetBack: { flex: 1, justifyContent: "flex-end", backgroundColor: color.scrim },
  sheet: { backgroundColor: color.raised, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: margin.list, paddingTop: space.s, gap: space.m },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: color.borderStrong, marginBottom: space.s },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: space.m },
  skeletonFace: { width: face.xl, height: face.xl, borderRadius: face.xl / 2, backgroundColor: color.surface },
  skeletonLine: { height: space.m, borderRadius: space.m / 2, backgroundColor: color.surface },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.s, padding: margin.connect },
  segments: { flexDirection: "row", height: SEGMENT_H, padding: 2, borderRadius: radius.segment, backgroundColor: color.surface },
  segment: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.segment - 2 },
  segmentOn: { backgroundColor: color.float }
})

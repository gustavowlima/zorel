// The phone's shared pieces, on theme.ts only (the canvas's Desk* and M* components): text on the one scale, buttons,
// a card with inset dividers, a row, a section head, a switch, a segmented control, a pill, a field, a notice, a
// sheet, skeleton rows and an empty state. Every pressable has a role and a name for the screen reader; nothing is
// smaller than 44.
import { Children, type ComponentRef, Fragment, isValidElement, type ReactNode, useEffect, useRef } from "react"
import { ActivityIndicator, Animated, Modal, Platform, Pressable, StyleSheet, Text, type TextProps, TextInput, type TextInputProps, View, type ViewStyle, type StyleProp } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { t } from "@zorel/i18n"
import { usePressScale, useReducedMotion } from "./motion.ts"
import { color, face, margin, radius, size, space, type, weight } from "./theme.ts"

// Code, paths, addresses and the terminal: the system's monospace.
export const MONO = Platform.select({ ios: "Menlo", default: "monospace" })

// A View's instance (React Native 0.88 types it as a host element), for refs that measure or focus it.
export type ViewRef = ComponentRef<typeof View>

export type Tone = "text" | "secondary" | "muted" | "dim" | "accentText" | "warning" | "success" | "danger" | "onAccent"

export function T({ kind = "body", strong, tone = "text", style, ...rest }: TextProps & { kind?: keyof typeof type; strong?: keyof typeof weight; tone?: Tone }) {
  return <Text {...rest} style={[type[kind], { color: color[tone], fontWeight: weight[strong ?? "regular"] }, style]} />
}

// DeskButton: primary is the one solid blue action of a screen; secondary the tonal fill; ghost text only (text-2);
// link a blue text action; danger the destructive one in red text. Always a pill; main 50 high, compact (a card's) 40.
type Variant = "primary" | "secondary" | "ghost" | "link" | "danger"
const BUTTON: Record<Variant, { fill?: string; ink: Tone }> = {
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

// A card (opaque surface, radius 20, hairline). `divided` puts an inset hairline between its children, starting at
// `inset` (the text column: 58 after a 26 face, margin.card for rows without one).
export function Card({ children, divided = false, inset = size.rowInset, style }: { children: ReactNode; divided?: boolean; inset?: number; style?: StyleProp<ViewStyle> }) {
  const items = divided ? Children.toArray(children).filter(isValidElement) : null
  return (
    <View style={[styles.card, style]}>
      {items
        ? items.map((child, i) => (
            <Fragment key={child.key ?? i}>
              {i > 0 && <Divider inset={inset} />}
              {child}
            </Fragment>
          ))
        : children}
    </View>
  )
}

export function Divider({ inset = size.rowInset }: { inset?: number }) {
  return <View style={[styles.divider, { marginLeft: inset }]} />
}

// A row in a card (60 high): a face or icon, the title over a muted sub, the time top right, a trailing slot (a
// status word, a switch, a chevron). Pressable when it has onPress; `selected` is the white 8% fill.
type RowProps = {
  title: string
  sub?: string | undefined
  lead?: ReactNode
  trailing?: ReactNode
  time?: string | undefined
  onPress?: (() => void) | undefined
  label?: string | undefined // the screen reader's name when the title alone isn't enough
  hint?: string | undefined
  strong?: boolean // 600 title (a card with an action)
  subTone?: Tone
  selected?: boolean
  lines?: number // the sub's lines (1)
}
export function Row({ title, sub, lead, trailing, time, onPress, label, hint, strong = false, subTone = "muted", selected = false, lines = 1 }: RowProps) {
  const body = (
    <>
      {lead}
      <View style={styles.grow}>
        <T kind="row" strong={strong ? "semibold" : "medium"} numberOfLines={1}>
          {title}
        </T>
        {sub ? (
          <T kind="small" tone={subTone} numberOfLines={lines}>
            {sub}
          </T>
        ) : null}
      </View>
      {time ? (
        <T kind="small" tone="dim" style={styles.time}>
          {time}
        </T>
      ) : null}
      {trailing}
    </>
  )
  const look = [styles.row, selected && styles.selected]
  if (!onPress) return <View style={look}>{body}</View>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? [title, sub, time].filter(Boolean).join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [look, pressed && { backgroundColor: color.fillFaint }]}
    >
      {body}
    </Pressable>
  )
}

// A section's head over a card: 13/600 in text-2, an optional count beside it, an optional blue link at the right.
export function Section({ title, count, action }: { title: string; count?: number | string | undefined; action?: { label: string; onPress: () => void; hint?: string } | undefined }) {
  return (
    <View style={styles.section}>
      <T kind="section" strong="semibold" tone="secondary" accessibilityRole="header">
        {title}
        {count !== undefined ? <T kind="section" tone="muted">{`  ${count}`}</T> : null}
      </T>
      <View style={styles.grow} />
      {action && (
        <Pressable accessibilityRole="link" accessibilityLabel={action.label} accessibilityHint={action.hint} onPress={action.onPress} hitSlop={space.m}>
          <T kind="section" tone="accentText">
            {action.label}
          </T>
        </Pressable>
      )}
    </View>
  )
}

// A pill of state (Início's "3 pendências"): the faint fill, a hairline, a dot in a tone.
export function Pill({ label, dot }: { label: string; dot?: string | undefined }) {
  return (
    <View style={styles.pill}>
      {dot ? <View style={[styles.pillDot, { backgroundColor: dot }]} /> : null}
      <T kind="small" tone="secondary">
        {label}
      </T>
    </View>
  )
}

// DeskSwitch: 36×20, blue when on, takes effect at once (never a Save). The knob springs across.
export function Switch({ value, onValueChange, label, hint, disabled = false }: { value: boolean; onValueChange: (on: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const reduced = useReducedMotion()
  const x = useRef(new Animated.Value(value ? 1 : 0)).current
  useEffect(() => {
    if (reduced) x.setValue(value ? 1 : 0)
    else Animated.spring(x, { toValue: value ? 1 : 0, speed: 24, bounciness: 4, useNativeDriver: true }).start()
  }, [reduced, value, x])
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      hitSlop={{ top: space.m, bottom: space.m, left: space.s, right: space.s }}
      style={[styles.switch, { backgroundColor: value ? color.accent : color.controlActive, opacity: disabled ? 0.45 : 1 }]}
    >
      <Animated.View style={[styles.knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, SWITCH_TRAVEL] }) }] }]} />
    </Pressable>
  )
}
const SWITCH_TRAVEL = 16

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
      <T kind="small" strong="medium" tone="secondary">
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
  const ink = NOTICE[tone]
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

const NOTICE = { danger: color.danger, warning: color.warning, info: color.accentText } as const

// A sheet from the bottom: the screen behind dims, a tap outside or the Android Back closes it, focus stays inside.
export function Sheet({ open, onClose, title, closeLabel, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetBack}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]}>
          <View style={styles.grabber} />
          <T kind="title" strong="semibold" accessibilityRole="header">
            {title}
          </T>
          {children}
        </View>
      </View>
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

// DeskSegmented: a pill track (faint fill, hairline), options 28 high, the chosen one on the selection fill with a
// hairline. Used as tabs inside an open screen (at most 4 one-word segments), read as "{name}, tab {i} of {n}".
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
            style={[styles.segment, on && styles.selected]}
          >
            <T kind="small" strong="medium" tone={on ? "text" : "muted"} numberOfLines={1}>
              {it.label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}
const SEGMENT_H = 28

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
  button: { flexDirection: "row", gap: space.s, minHeight: size.touch, paddingHorizontal: space.xl, alignItems: "center", justifyContent: "center", borderRadius: radius.button },
  iconButton: { width: size.send, height: size.send, borderRadius: size.send / 2, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: color.surface, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: color.border, overflow: "hidden" },
  divider: { height: 1, marginRight: space.l, backgroundColor: color.border },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.row, paddingVertical: space.s + 2, paddingHorizontal: space.l },
  selected: { backgroundColor: color.fill, borderWidth: 1, borderColor: color.border },
  time: { alignSelf: "flex-start", marginTop: 3 },
  section: { flexDirection: "row", alignItems: "baseline", gap: space.s, paddingHorizontal: space.xs, paddingTop: space.s },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 11, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  switch: { width: 36, height: 20, padding: 2, borderRadius: radius.round, justifyContent: "center" },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: color.onAccent },
  choice: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.touch, padding: space.l, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  field: { gap: space.s },
  input: { minHeight: size.field, borderRadius: radius.control, paddingHorizontal: space.l, backgroundColor: color.surface, color: color.text, borderWidth: 1, borderColor: color.border },
  notice: { flexDirection: "row", alignItems: "center", gap: space.m, marginHorizontal: margin.card, marginVertical: space.s, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.card, borderWidth: 1, backgroundColor: color.float },
  noticeDot: { width: space.s, height: space.s, borderRadius: space.xs },
  noticeAction: { minHeight: size.touch, justifyContent: "center" },
  sheetBack: { flex: 1, justifyContent: "flex-end", backgroundColor: color.scrim },
  sheet: { backgroundColor: color.raised, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: margin.list, paddingTop: space.s, gap: space.m },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: color.borderStrong, marginBottom: space.s },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: space.m },
  skeletonFace: { width: face.xl, height: face.xl, borderRadius: face.xl / 2, backgroundColor: color.surface },
  skeletonLine: { height: space.m, borderRadius: space.m / 2, backgroundColor: color.surface },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.s, padding: margin.connect },
  segments: { flexDirection: "row", alignSelf: "stretch", gap: 2, padding: 3, borderRadius: radius.segment, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  segment: { flex: 1, height: SEGMENT_H, paddingHorizontal: space.m, alignItems: "center", justifyContent: "center", borderRadius: radius.segment, borderWidth: 1, borderColor: "transparent" }
})

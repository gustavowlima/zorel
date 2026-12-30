// The phone's controls: a switch, a segmented control and a field.
import { useEffect, useRef } from "react"
import { Animated, Pressable, TextInput, type TextInputProps, View } from "react-native"
import { t } from "@zorel/i18n"
import { Check } from "./icons"
import { useReducedMotion } from "./motion"
import { caret, color, size, space, type } from "./theme"
import { T } from "./ui-text"
import { SEGMENT_H, styles } from "./ui-styles"

// DeskSwitch: 36×20, ink when on, takes effect at once (never a Save). The knob springs across.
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
      style={[styles.switch, { backgroundColor: value ? color.primary : color.controlActive, opacity: disabled ? 0.45 : 1 }]}
    >
      <Animated.View style={[styles.knob, value && { backgroundColor: color.onPrimary }, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, SWITCH_TRAVEL] }) }] }]} />
    </Pressable>
  )
}
const SWITCH_TRAVEL = 16

// A round check mark box for a pick-list row's trailing slot.
export const Tick = ({ on }: { on: boolean }) => <View style={[styles.box, on && styles.boxOn]}>{on && <Check size={12} color={color.onPrimary} />}</View>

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
        {...caret}
        style={[styles.input, type.body, input.multiline && { paddingVertical: space.m }, error ? { borderColor: color.danger, borderWidth: 1.5 } : null]}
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

// DeskSegmented: a tray with the controls' corner (faint fill, hairline), options 28 high, the chosen one on the active fill. Used as tabs inside an open screen (at most 4 one-word segments), read as "{name}, tab {i} of {n}".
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
            <T kind="small" strong="medium" tone={on ? "text" : "muted"} numberOfLines={1}>
              {it.label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

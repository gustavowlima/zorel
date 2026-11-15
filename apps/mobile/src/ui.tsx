// The few shared pieces: a main button (solid, or plain for a second choice next to it) and a centered message.
// Colors come from the navigation theme (light or dark, following the phone).
import { useTheme } from "expo-router"
import type { ReactNode } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"

type ButtonProps = { children: string; onPress: () => void; busy?: boolean; disabled?: boolean; plain?: boolean }
export function Button({ children, onPress, busy = false, disabled = false, plain = false }: ButtonProps) {
  const { colors } = useTheme()
  const ink = plain ? colors.primary : "#fff"
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: plain ? "transparent" : colors.primary, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 }]}
    >
      {busy ? <ActivityIndicator color={ink} /> : <Text style={[styles.buttonText, { color: ink }]}>{children}</Text>}
    </Pressable>
  )
}

export function Message({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  const { colors } = useTheme()
  return (
    <View style={styles.message}>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      {body ? <Text style={[styles.body, { color: colors.text }]}>{body}</Text> : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 12, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 17, fontWeight: "600" },
  message: { flex: 1, padding: 24, gap: 12, justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 22, opacity: 0.7 }
})

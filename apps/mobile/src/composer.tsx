// The message box, fixed at the bottom (design spec §4.1, §5.5): "{agent} answers ▾" above it opens "Who answers?";
// the box keeps taking text while someone works, and its round button turns into Stop when there's nothing to send
// ("Stop {name}'s reply"). Text only in M2 (attachments later).
import type { Agent } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { forwardRef, useEffect, useState } from "react"
import { Pressable, StyleSheet, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Face, toneOf } from "./face.tsx"
import { ArrowUp, Chevron, StopSquare } from "./icons.tsx"
import { color, face, margin, radius, size, space, type } from "./theme.ts"
import { T, type ViewRef } from "./ui.tsx"

type Props = {
  placeholder: string
  who: Agent | undefined // who answers now
  agents: ReadonlyArray<Agent>
  onWho: () => void
  onSend: (text: string) => void
  working?: { name: string; onStop: () => void } | undefined
  disabled?: boolean
  // Text put in the box from outside (an idea from "Start here"); a new object each time, so the same idea twice works.
  fill?: { readonly text: string } | undefined
}

export const Composer = forwardRef<ViewRef, Props>(function Composer({ placeholder, who, agents, onWho, onSend, working, disabled = false, fill }, ref) {
  const insets = useSafeAreaInsets()
  const [text, setText] = useState("")
  useEffect(() => {
    if (fill) setText(fill.text)
  }, [fill])
  const ready = text.trim().length > 0 && !disabled
  const stop = working && !ready
  const press = () => {
    if (stop) return working.onStop()
    if (!ready) return
    onSend(text.trim())
    setText("")
  }
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.s) }]}>
      {who && (
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.chat.pick", { name: who.name })} onPress={onWho} hitSlop={space.s} style={styles.who}>
          <Face tone={toneOf(who, agents)} size={face.s} />
          <T kind="small" strong="medium" tone="secondary">
            {t("mobile.chat.answers", { name: who.name })}
          </T>
          <Chevron direction="down" size={10} color={color.muted} />
        </Pressable>
      )}
      <View ref={ref} style={styles.box}>
        <TextInput
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          placeholderTextColor={color.muted}
          selectionColor={color.accent}
          value={text}
          onChangeText={setText}
          multiline
          editable={!disabled}
          style={[styles.input, type.lead]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={stop ? t("mobile.chat.stop", { name: working.name }) : t("mobile.chat.send")}
          accessibilityState={{ disabled: !stop && !ready }}
          disabled={!stop && !ready}
          onPress={press}
          style={({ pressed }) => [styles.send, { backgroundColor: stop || ready ? color.accent : color.surface, opacity: pressed ? 0.8 : 1 }]}
        >
          {stop ? <StopSquare size={14} /> : <ArrowUp size={18} color={ready ? color.onAccent : color.dim} />}
        </Pressable>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  bar: { gap: space.s, paddingHorizontal: margin.card, paddingTop: space.s, backgroundColor: color.frame, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  who: { flexDirection: "row", alignItems: "center", gap: space.s, alignSelf: "flex-start", minHeight: size.touch - space.m, paddingHorizontal: space.xs },
  box: { flexDirection: "row", alignItems: "flex-end", gap: space.s, minHeight: size.touch + space.s, padding: space.xs, paddingLeft: space.l, borderRadius: radius.composer, backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderStrong },
  input: { flex: 1, minHeight: size.send, maxHeight: 140, paddingTop: space.m - 1, paddingBottom: space.m - 1, color: color.text },
  send: { width: size.send, height: size.send, borderRadius: size.send / 2, alignItems: "center", justifyContent: "center" }
})

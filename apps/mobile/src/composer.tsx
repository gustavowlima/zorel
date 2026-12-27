// The message box, fixed at the bottom (DeskComposer; design spec §4.1, §5.5): "{agent} answers ▾" above it
// opens "Who answers?"; only two symbols: @ opens a list of who can be called (the chat's agents first) and + opens
// what else the box can do (the screen's sheet: a photo, a file, call someone, a skill, summarize…). Files show as
// chips over the box ("Attaching…", an error, × to remove). The box keeps taking text while someone works, and its
// round button turns into Stop when there's nothing to send ("Stop {name}'s reply"). The box is a card: the text on top,
// and under it the tools (+) on the left and the send on the right, blue only once there is something to send.
import type { Agent } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { forwardRef, useEffect, useState, type ReactNode } from "react"
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Face, toneOf } from "./face"
import { ArrowUp, Chevron, Plus, StopSquare } from "./icons"
import { color, face, radius, size, space, type } from "./theme"
import { IconButton } from "./ui-buttons"
import { styles as ui } from "./ui-styles"
import { T, type ViewRef } from "./ui-text"
import { applyMention, mentionables, mentionAt } from "./view"

const MENTION_ROWS = 5

export type Attaching = { readonly key: string; readonly name: string; readonly mime?: string | undefined; readonly uri?: string | undefined; readonly state: "uploading" | "ready" | "failed"; readonly error?: string | undefined }

type Props = {
  modelPicker?: ReactNode
  placeholder: string
  who: Agent | undefined // who answers now
  agents: ReadonlyArray<Agent>
  onWho: () => void
  onSend: (text: string) => void
  working?: { name: string; onStop: () => void } | undefined
  disabled?: boolean
  // Text put in the box from outside (an idea from "Start here"); a new object each time, so the same idea twice works.
  fill?: { readonly text: string } | undefined
  // Text added at the end (+ › Call someone's "@", a skill's "$handle"); a new object each time.
  append?: { readonly text: string } | undefined
  // The + button (absent: no +), the files chosen, and the chat's agents for @ (absent: @ is text).
  onMore?: (() => void) | undefined
  files?: ReadonlyArray<Attaching> | undefined
  onRemoveFile?: ((key: string) => void) | undefined
  members?: ReadonlyArray<Agent> | undefined
}

export const Composer = forwardRef<ViewRef, Props>(function Composer(
  { modelPicker, placeholder, who, agents, onWho, onSend, working, disabled = false, fill, append, onMore, files = [], onRemoveFile, members },
  ref
) {
  const insets = useSafeAreaInsets()
  const [text, setText] = useState("")
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (fill) setText(fill.text)
  }, [fill])
  useEffect(() => {
    if (!append) return
    setText((now) => (now && !/\s$/.test(now) ? `${now} ` : now) + append.text)
    setCursor(undefined)
  }, [append])

  const uploading = files.some((f) => f.state === "uploading")
  const hasFiles = files.some((f) => f.state === "ready")
  const ready = (text.trim().length > 0 || hasFiles) && !uploading && !disabled
  const stop = working && !ready
  const press = () => {
    if (stop) return working.onStop()
    if (!ready) return
    onSend(text.trim())
    setText("")
  }

  // @ under the cursor (the end when the cursor isn't known): who can be called, filtered by what's typed.
  const at = members ? mentionAt(text, cursor ?? text.length) : undefined
  const options = at && members ? mentionables(members, agents, at.query).slice(0, MENTION_ROWS) : []

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.s) }]}>
      {options.length > 0 && at && (
        <View style={styles.mentions} accessibilityRole="list">
          {options.map(({ agent, member }, i) => (
            <View key={agent.id}>
              {(i === 0 || options[i - 1]?.member !== member) && (
                <T kind="label" strong="semibold" tone="muted" style={styles.group}>
                  {member ? t("mobile.box.inChat") : t("mobile.box.callIn")}
                </T>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={[agent.name, agent.title, member ? t("mobile.box.inChat") : t("mobile.box.callIn")].filter(Boolean).join(", ")}
                onPress={() => {
                  const next = applyMention(text, at, agent)
                  setText(next.text)
                  setCursor(next.cursor)
                }}
                style={({ pressed }) => [styles.mention, pressed && { backgroundColor: color.fill }]}
              >
                <Face name={agent.name} tone={toneOf(agent, agents)} size={face.m} />
                <View style={ui.grow}>
                  <T kind="body" numberOfLines={1}>
                    {agent.name}
                  </T>
                  {agent.title ? (
                    <T kind="small" tone="muted" numberOfLines={1}>
                      {agent.title}
                    </T>
                  ) : null}
                </View>
              </Pressable>
            </View>
          ))}
        </View>
      )}
      {who && (
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.chat.pick", { name: who.name })} onPress={onWho} hitSlop={space.s} style={styles.who}>
          <Face name={who.name} tone={toneOf(who, agents)} size={face.s} />
          <T kind="small" strong="medium" tone="secondary">
            {t("mobile.chat.answers", { name: who.name })}
          </T>
          <Chevron direction="down" size={10} color={color.muted} />
        </Pressable>
      )}
      {files.length > 0 && (
        <View style={styles.files}>
          {files.map((f) => (
            <View key={f.key} style={[styles.file, f.state === "failed" && styles.fileFailed]} accessible accessibilityLabel={[f.name, f.state === "uploading" ? t("mobile.box.attaching") : f.error].filter(Boolean).join(", ")}>
              {f.state === "uploading" && <ActivityIndicator size="small" color={color.muted} />}
              <T kind="small" tone={f.state === "failed" ? "danger" : "secondary"} numberOfLines={1} style={styles.fileName}>
                {f.state === "failed" && f.error ? f.error : f.name}
              </T>
              {onRemoveFile && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.box.remove", { name: f.name })} hitSlop={space.m} onPress={() => onRemoveFile(f.key)}>
                  <T kind="small" tone="muted">
                    {"×"}
                  </T>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}
      <View ref={ref} style={styles.box}>
        <TextInput
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          placeholderTextColor={color.dim}
          selectionColor={color.accent}
          value={text}
          onChangeText={(v) => {
            setText(v)
            setCursor(undefined)
          }}
          onSelectionChange={(e) => setCursor(e.nativeEvent.selection.end)}
          multiline
          editable={!disabled}
          style={[styles.input, type.body]}
        />
        <View style={styles.tools}>
          {onMore && (
            <View style={styles.more}>
              <IconButton label={t("mobile.box.more")} onPress={onMore}>
                <Plus size={18} color={color.secondary} />
              </IconButton>
            </View>
          )}
          <View style={ui.grow} />
          {modelPicker}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={stop ? t("mobile.chat.stop", { name: working.name }) : t("mobile.chat.send")}
            accessibilityState={{ disabled: !stop && !ready }}
            disabled={!stop && !ready}
            onPress={press}
            hitSlop={(size.touch - size.send) / 2}
            style={({ pressed }) => [styles.send, { backgroundColor: stop || ready ? color.accent : color.control, opacity: pressed ? 0.8 : 1 }]}
          >
            {stop ? <StopSquare size={12} /> : <ArrowUp size={16} color={ready ? color.onAccent : color.muted} />}
          </Pressable>
        </View>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  bar: { gap: space.s, paddingHorizontal: space.m, paddingTop: space.s, backgroundColor: color.canvas },
  who: { flexDirection: "row", alignItems: "center", gap: space.s, alignSelf: "flex-start", minHeight: size.touch - space.m, paddingHorizontal: space.xs },
  box: { gap: space.s + 2, paddingTop: 14, paddingBottom: space.s + 2, paddingLeft: space.l, paddingRight: space.m, borderRadius: radius.composer, backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
  input: { minHeight: 42, maxHeight: 140, padding: 0, color: color.text },
  tools: { flexDirection: "row", alignItems: "center", gap: space.s, height: 32 + space.xs },
  more: { marginLeft: -7 },
  send: { width: size.send, height: size.send, borderRadius: radius.control, alignItems: "center", justifyContent: "center" },
  mentions: { paddingVertical: space.xs, borderRadius: radius.card, backgroundColor: color.float, borderWidth: 1, borderColor: color.borderStrong },
  group: { paddingHorizontal: space.m, paddingTop: space.s },
  mention: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.touch, paddingHorizontal: space.m },
  files: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  file: { flexDirection: "row", alignItems: "center", gap: space.s, maxWidth: "100%", paddingHorizontal: space.m, minHeight: size.touch - space.m, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  fileFailed: { borderColor: color.danger },
  fileName: { flexShrink: 1 }
})

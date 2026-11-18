// What an agent did, folded into one pill of 34 over its reply (design spec §5.5): working, the step under way and how
// many so far, with a spinner; done, what it adds up to (the web's summary), with a green check. A tap opens the list.
import type { Message } from "@zorel/contracts"
import type { WorkStep } from "@zorel/contracts/events"
import { locale, type MessageKey, t } from "@zorel/i18n"
import { useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native"
import Animated, { FadeIn, FadeOut } from "react-native-reanimated"
import { Check, Dot } from "./icons.tsx"
import { useReducedMotion } from "./motion.ts"
import { color, radius, size, space } from "./theme.ts"
import { T, styles as ui } from "./ui.tsx"
import { liveTitle, type StepsLine, savedTitle } from "./view.ts"

// "Read 2 files and ran 3 commands", in the interface's language.
function sentence(parts: ReadonlyArray<{ kind: string; count: number }>) {
  const words = parts.map((p) => t(`activity.did.${p.kind}` as MessageKey, { count: p.count }))
  const joined = typeof Intl.ListFormat === "function" ? new Intl.ListFormat(locale(), { type: "conjunction" }).format(words) : words.join(", ")
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

type Row = { key: string; title: string; status: string }
export const liveRows = (steps: ReadonlyArray<WorkStep>): Row[] => steps.map((s) => ({ key: s.id, title: liveTitle(s), status: s.status }))
export const savedRows = (m: Pick<Message, "steps">): Row[] =>
  m.steps.flatMap((s, i) => (s.tool === "thought" || s.tool === "reply" ? [] : [{ key: String(i), title: savedTitle(s), status: s.status }]))

export function StepsPill({ line, rows }: { line: StepsLine; rows: ReadonlyArray<Row> }) {
  const [open, setOpen] = useState(false)
  const reduced = useReducedMotion()
  const working = line.kind === "working"
  const text = working ? `${line.title} · ${t("mobile.chat.steps", { count: line.count })}` : sentence(line.parts)
  const failed = line.kind === "done" && line.failed > 0 ? t("activity.errors", { count: line.failed }) : undefined
  const failedTail = failed && `· ${failed}`
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[text, failed].filter(Boolean).join(", ")}
        accessibilityHint={open ? t("mobile.chat.closeSteps") : t("mobile.chat.openSteps")}
        accessibilityState={{ expanded: open, busy: working }}
        onPress={() => setOpen(!open)}
        hitSlop={(size.touch - size.stepPill) / 2}
        style={({ pressed }) => [styles.pill, { opacity: pressed ? 0.8 : 1 }]}
      >
        {working ? reduced ? <Dot size={8} color={color.accentText} /> : <ActivityIndicator size="small" color={color.accentText} /> : <Check size={14} />}
        <T kind="small" tone={working ? "accentText" : "secondary"} numberOfLines={1} style={styles.text}>
          {text}
        </T>
        {failed && (
          <T kind="small" tone="danger">
            {failedTail}
          </T>
        )}
      </Pressable>
      {open && (
        // The list fades in and out as one block (never each row: the rows are not animated).
        <Animated.View entering={FadeIn.duration(reduced ? 0 : 160)} exiting={FadeOut.duration(reduced ? 0 : 120)} style={styles.list}>
          {rows.map((r) => (
            <View key={r.key} style={styles.row} accessible accessibilityLabel={`${r.title}${r.status === "error" ? `, ${t("activity.failedStep")}` : ""}`}>
              <Dot size={6} color={r.status === "error" ? color.danger : r.status === "running" || r.status === "waiting" ? color.accentText : color.dim} />
              <T kind="small" tone={r.status === "error" ? "danger" : "muted"} numberOfLines={2} style={ui.grow}>
                {r.title}
              </T>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.s, alignItems: "flex-start" },
  pill: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.stepPill, maxWidth: "100%", paddingHorizontal: space.m, borderRadius: size.stepPill / 2, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  text: { flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: space.s },
  list: { gap: space.xs, paddingLeft: space.m, paddingVertical: space.xs, borderLeftWidth: 1, borderLeftColor: color.borderStrong, marginLeft: space.m, borderRadius: radius.control }
})

// The frame of what an agent asks in the conversation, before and after the answer, so both read as the same card: who asks and
// the request, then, tied to it under a hairline, a foot with the buttons (`open`) or the answer (`answered`, quieter).
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { AlertGlyph } from "./icons"
import { color, margin, radius, space } from "./theme"
import { T } from "./ui-text"
import { styles as ui } from "./ui-styles"

const LOOKS = {
  open: { mark: <AlertGlyph />, tone: "warning", fill: color.surface, border: color.borderStrong },
  answered: { mark: null, tone: "muted", fill: color.canvas, border: color.border }
} as const

export function AskFrame({ look, head, foot, children }: { look: keyof typeof LOOKS; head: string; foot: ReactNode; children?: ReactNode }) {
  const s = LOOKS[look]
  return (
    <View style={[styles.card, { backgroundColor: s.fill, borderColor: s.border }]}>
      <View style={styles.body}>
        <View style={styles.head} accessible accessibilityRole="header">
          {s.mark}
          <T kind="section" strong="medium" tone={s.tone} style={ui.grow}>
            {head}
          </T>
        </View>
        {children}
      </View>
      <View style={styles.foot}>{foot}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, overflow: "hidden" },
  body: { gap: space.s + 2, paddingVertical: space.m + 2, paddingHorizontal: margin.card },
  head: { flexDirection: "row", alignItems: "center", gap: space.s },
  foot: { flexDirection: "row", alignItems: "center", gap: space.s, paddingVertical: space.s + 2, paddingHorizontal: margin.card, borderTopWidth: 1, borderTopColor: color.border }
})

// "Who answers?" (design spec §5.5, board 13 F): each agent in plain words — face, name and "{role} · {what it does}"
// (Agent.title and Agent.description) — with the recommended one first and marked. Choosing someone else names them
// at the start of the message, as the server reads mentions.
import type { Agent } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { Face, toneOf } from "./face.tsx"
import { Check } from "./icons.tsx"
import { color, face, radius, space } from "./theme.ts"
import { Sheet } from "./ui-feedback.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"

type Props = { open: boolean; onClose: () => void; choices: ReadonlyArray<Agent>; agents: ReadonlyArray<Agent>; recommended: Agent | undefined; chosen: Agent | undefined; onChoose: (a: Agent) => void }

export function WhoAnswers({ open, onClose, choices, agents, recommended, chosen, onChoose }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.chat.whoTitle")} closeLabel={t("mobile.cancel")}>
      {recommended && (
        <T kind="body" tone="muted">
          {t("mobile.chat.whoBody", { name: recommended.name })}
        </T>
      )}
      <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
        {choices.map((a) => {
          const role = [a.title, a.description].filter(Boolean).join(" · ")
          const picked = a.id === chosen?.id
          const best = a.id === recommended?.id
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityState={{ selected: picked }}
              accessibilityLabel={[a.name, best ? t("mobile.chat.recommended") : "", role, picked ? t("mobile.chat.chosen") : ""].filter(Boolean).join(", ")}
              onPress={() => {
                onChoose(a)
                onClose()
              }}
              style={({ pressed }) => [styles.row, picked && ui.selected, { opacity: pressed ? 0.85 : 1 }]}
            >
              <Face name={a.name} tone={toneOf(a, agents)} size={face.xl} />
              <View style={ui.grow}>
                <View style={styles.name}>
                  <T kind="lead" strong="semibold" numberOfLines={1} style={styles.shrink}>
                    {a.name}
                  </T>
                  {best && (
                    <View style={styles.badge}>
                      <T kind="label" strong="semibold" tone="accentText">
                        {t("mobile.chat.recommended")}
                      </T>
                    </View>
                  )}
                </View>
                {role ? (
                  <T kind="small" tone="muted" numberOfLines={2}>
                    {role}
                  </T>
                ) : null}
              </View>
              {picked && <Check size={16} color={color.accentText} />}
            </Pressable>
          )
        })}
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  list: { maxHeight: 420 },
  listBody: { gap: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.s, borderRadius: radius.button },
  name: { flexDirection: "row", alignItems: "center", gap: space.s },
  shrink: { flexShrink: 1 },
  badge: { paddingHorizontal: space.s, paddingVertical: 2, borderRadius: radius.round, backgroundColor: color.accentSoft }
})

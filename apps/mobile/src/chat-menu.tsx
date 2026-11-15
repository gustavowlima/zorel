// The conversation's ••• (design spec M1–M3 §4.2, M4–M6 §1.2 and §1.3): See the browser, then what M4 adds as it
// comes. Only what this version has; never an item "coming soon".
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { Pressable, StyleSheet, View } from "react-native"
import { Dots } from "./icons.tsx"
import { useDevTools } from "./prefs.ts"
import { color, radius, size, space } from "./theme.ts"
import { Sheet, T } from "./ui.tsx"

export function ChatMoreButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.chat.more")} onPress={onPress} hitSlop={(size.touch - size.pill) / 2} style={({ pressed }) => [styles.button, { opacity: pressed ? 0.8 : 1 }]}>
      <Dots size={18} color={color.secondary} />
    </Pressable>
  )
}

type Row = { readonly id: string; readonly label: string; readonly hint?: string | undefined; readonly go: () => void }

export function ChatMenu({ open, onClose, chatId, hasFolder }: { open: boolean; onClose: () => void; chatId: string; hasFolder: boolean }) {
  const [devTools] = useDevTools()
  const work = (tab: "changes" | "files" | "git") => () => router.push({ pathname: "/work/[chat]", params: { chat: chatId, tab } })
  const rows: Row[] = [
    { id: "browser", label: t("mobile.chat.seeBrowser"), go: () => router.push({ pathname: "/browser/[chat]", params: { chat: chatId } }) },
    // Work, only for a conversation whose project has a folder.
    ...(hasFolder
      ? [
          { id: "changes", label: t("mobile.chat.whatChanged"), go: work("changes") },
          { id: "files", label: t("mobile.work.files"), go: work("files") },
          { id: "git", label: t("mobile.work.git"), hint: t("mobile.chat.gitHint"), go: work("git") }
        ]
      : []),
    // The terminal, only with the dev tools on (as on the desktop).
    ...(hasFolder && devTools ? [{ id: "terminal", label: t("mobile.terminal.title"), hint: t("mobile.chat.terminalHint"), go: () => router.push({ pathname: "/terminal/[chat]", params: { chat: chatId } }) }] : [])
  ]
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.chat.more")} closeLabel={t("mobile.cancel")}>
      <View style={styles.group}>
        {rows.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            accessibilityLabel={r.hint ? `${r.label}. ${r.hint}` : r.label}
            onPress={() => {
              onClose()
              r.go()
            }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.raised }]}
          >
            <T kind="lead">{r.label}</T>
            {r.hint ? (
              <T kind="small" tone="muted">
                {r.hint}
              </T>
            ) : null}
          </Pressable>
        ))}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  button: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
  group: { borderRadius: radius.card, backgroundColor: color.surface, overflow: "hidden" },
  row: { gap: space.xs / 2, minHeight: size.menuItem, justifyContent: "center", paddingHorizontal: space.l, paddingVertical: space.s }
})

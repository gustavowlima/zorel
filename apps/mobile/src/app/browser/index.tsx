// Navegador as a place (design spec M1–M3 §4.1, board 8 E): the browser of the conversation at work first (waiting
// on you, then working, then newest, as in Recentes); "Conversation" switches to another one's. The server doesn't say
// yet which conversation's agent is in its browser, so the order is the conversations'.
import type { Chat } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { BrowserView } from "../../browser-view.tsx"
import { PlaceGate, useChats } from "../../chats.tsx"
import { useLink } from "../../link.tsx"
import { PlaceTop } from "../../nav.tsx"
import { color, radius, size, space } from "../../theme.ts"
import { Empty, Sheet, SkeletonRows } from "../../ui-feedback.tsx"
import { styles as ui } from "../../ui-styles.ts"
import { T } from "../../ui-text.tsx"
import { orderRecent } from "../../view.ts"

export default function BrowserPlace() {
  return (
    <PlaceGate>
      <Place />
    </PlaceGate>
  )
}

function Place() {
  const { statuses } = useLink()
  const { chats } = useChats()
  const [chosen, setChosen] = useState<string | undefined>(undefined)
  const [picking, setPicking] = useState(false)
  const rows = orderRecent(chats ?? [], statuses)
  const chat = rows.find((c) => c.id === chosen) ?? rows[0]
  const top = (
    <PlaceTop
      title={t("mobile.browser.title")}
      place="browser"
      actions={
        rows.length > 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.browser.otherChat")} onPress={() => setPicking(true)} hitSlop={(size.touch - size.pill) / 2} style={({ pressed }) => [styles.pick, { opacity: pressed ? 0.8 : 1 }]}>
            <T kind="small" strong="semibold" tone="secondary">
              {t("mobile.browser.chat")}
            </T>
          </Pressable>
        ) : null
      }
    />
  )
  if (chats === undefined)
    return (
      <View style={styles.screen}>
        {top}
        <SkeletonRows count={2} label={t("mobile.browser.opening")} />
      </View>
    )
  if (!chat)
    return (
      <View style={styles.screen}>
        {top}
        <Empty title={t("mobile.recent.emptyTitle")} body={t("mobile.browser.noChats")} />
      </View>
    )
  return (
    <>
      <BrowserView key={chat.id} chat={chat} top={top} />
      <ChatPicker open={picking} onClose={() => setPicking(false)} chats={rows} current={chat.id} onPick={setChosen} />
    </>
  )
}

function ChatPicker({ open, onClose, chats, current, onPick }: { open: boolean; onClose: () => void; chats: ReadonlyArray<Chat>; current: string; onPick: (id: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.browser.otherChat")} closeLabel={t("mobile.cancel")}>
      <ScrollView style={styles.list}>
        {chats.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityState={{ selected: c.id === current }}
            accessibilityLabel={c.title || t("mobile.recent.untitled")}
            onPress={() => {
              onClose()
              onPick(c.id)
            }}
            style={({ pressed }) => [styles.row, c.id === current && ui.selected, pressed && { opacity: 0.8 }]}
          >
            <T kind="lead" strong={c.id === current ? "semibold" : "regular"} numberOfLines={1}>
              {c.title || t("mobile.recent.untitled")}
            </T>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  pick: { height: size.pill, paddingHorizontal: space.m, justifyContent: "center", borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  list: { maxHeight: 420 },
  row: { minHeight: size.menuItem, justifyContent: "center", paddingHorizontal: space.m, borderRadius: radius.menuItem, borderWidth: 1, borderColor: "transparent" }
})

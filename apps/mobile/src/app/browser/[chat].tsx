// The browser opened from a conversation (design spec M1–M3 §4.2, frame 09): back, "Browser" with the conversation's
// title under it, then the same screen as the place.
import { t } from "@zorel/i18n"
import { useLocalSearchParams } from "expo-router"
import { StyleSheet, View } from "react-native"
import { BrowserView } from "../../browser-view.tsx"
import { PlaceGate, useChats } from "../../chats.tsx"
import { BackTop } from "../../nav.tsx"
import { color } from "../../theme.ts"
import { Empty, SkeletonRows } from "../../ui-feedback.tsx"

export default function ChatBrowser() {
  return (
    <PlaceGate>
      <Screen />
    </PlaceGate>
  )
}

function Screen() {
  const { chat: id } = useLocalSearchParams<{ chat: string }>()
  const { chats } = useChats()
  const chat = chats?.find((c) => c.id === id)
  const title = chat?.title || t("mobile.recent.untitled")
  const top = <BackTop place={title} title={t("mobile.browser.title")} sub={title} />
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
        <Empty title={t("mobile.chat.failed")} />
      </View>
    )
  return <BrowserView chat={chat} top={top} />
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas }
})

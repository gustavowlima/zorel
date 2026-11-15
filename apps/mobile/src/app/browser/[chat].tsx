// The browser opened from a conversation (design spec M1–M3 §4.2): back, "Browser" with the conversation's title under
// it, then the same screen as the place.
import { t } from "@zorel/i18n"
import { useLocalSearchParams } from "expo-router"
import { StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { BrowserView } from "../../browser-view.tsx"
import { PlaceGate, useChats } from "../../chats.tsx"
import { BackButton } from "../../nav.tsx"
import { color, margin, size, space } from "../../theme.ts"
import { Empty, SkeletonRows, T, styles as ui } from "../../ui.tsx"

export default function ChatBrowser() {
  return (
    <PlaceGate>
      <Screen />
    </PlaceGate>
  )
}

function Screen() {
  const { chat: id } = useLocalSearchParams<{ chat: string }>()
  const insets = useSafeAreaInsets()
  const { chats } = useChats()
  const chat = chats?.find((c) => c.id === id)
  const title = chat?.title || t("mobile.recent.untitled")
  const top = (
    <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
      <BackButton place={title} />
      <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={`${t("mobile.browser.title")}, ${title}`}>
        <T kind="lead" strong="semibold" numberOfLines={1}>
          {t("mobile.browser.title")}
        </T>
        <T kind="small" tone="muted" numberOfLines={1}>
          {title}
        </T>
      </View>
    </View>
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
        <Empty title={t("mobile.chat.failed")} />
      </View>
    )
  return <BrowserView chat={chat} top={top} />
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.top, paddingHorizontal: margin.list, paddingBottom: space.s }
})

// Recentes (design spec §5.4): the conversations this person sees, waiting on you first, then at work, then newest,
// and the box at the bottom that starts a new one.
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback } from "react"
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native"
import { ChatRow, NewChatBox, PlaceGate, useChats } from "../chats.tsx"
import { useLink } from "../link.tsx"
import { PlaceTop } from "../nav.tsx"
import { color, space } from "../theme.ts"
import { Button, Empty, Notice, SkeletonRows, styles as ui } from "../ui.tsx"
import { orderRecent } from "../view.ts"

export default function Recent() {
  return (
    <PlaceGate>
      <RecentList />
    </PlaceGate>
  )
}

function RecentList() {
  const { statuses, agents, problem } = useLink()
  const { chats, failed, reload } = useChats()
  useFocusEffect(useCallback(() => reload(), [reload]))
  const rows = orderRecent(chats ?? [], statuses)
  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.recent.title")} place="recent" count={chats?.length} />
      {problem === "clock" ? (
        <Notice tone="danger" text={t("mobile.connect.error.clock")} />
      ) : failed && chats !== undefined ? (
        <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />
      ) : null}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {chats === undefined && !failed ? (
          <SkeletonRows count={4} label={t("mobile.recent.loading")} />
        ) : chats === undefined ? (
          <Empty title={t("mobile.recent.failed")}>
            <Button label={t("mobile.recent.retry")} onPress={reload} variant="secondary" />
          </Empty>
        ) : rows.length === 0 ? (
          <Empty title={t("mobile.recent.emptyTitle")} body={t("mobile.recent.emptyBody")} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(c) => c.id}
            renderItem={({ item }) => <ChatRow chat={item} status={statuses[item.id]} agents={agents} from="recent" />}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        )}
        <NewChatBox from="recent" />
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingVertical: space.s }
})

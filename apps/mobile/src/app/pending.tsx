// Pendências (design spec §5.6): everything waiting on the person, from every chat they see. Requests and questions
// first (newest on top), then memories an agent wants to keep, then what ended (decided here, or expired unanswered).
// "{n} waiting for you · the rest goes on by itself" under the title.
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { ExpiredCard, MemoryCard, QuestionCard, ReceiptCard, RequestCard } from "../decide.tsx"
import { PlaceGate, useChats } from "../chats.tsx"
import { PlaceTop } from "../nav.tsx"
import { usePending } from "../pending.tsx"
import { color, margin, space } from "../theme.ts"
import { Button, Empty, Notice, SkeletonRows, T } from "../ui.tsx"

export default function Pending() {
  return (
    <PlaceGate>
      <PendingList />
    </PlaceGate>
  )
}

function PendingList() {
  const { chats } = useChats()
  const { loaded, failed, approvals, memories, expired, receipts, count, refresh } = usePending()
  useFocusEffect(useCallback(() => refresh(), [refresh]))

  const titleOf = (chatId: string) => chats?.find((c) => c.id === chatId)?.title || t("mobile.recent.untitled")
  const nothing = approvals.length === 0 && memories.length === 0 && receipts.length === 0 && expired.length === 0

  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.pending.title")} place="pending" />
      {count > 0 && (
        <T kind="small" tone="muted" style={styles.sub}>
          {t("mobile.pending.summary", { count })}
        </T>
      )}
      {failed && loaded && <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />}
      {!loaded && !failed ? (
        <SkeletonRows count={2} label={t("mobile.pending.loading")} />
      ) : !loaded ? (
        <Empty title={t("mobile.pending.failed")}>
          <Button variant="secondary" label={t("mobile.recent.retry")} onPress={refresh} />
        </Empty>
      ) : nothing ? (
        <Empty title={t("mobile.pending.emptyTitle")} body={t("mobile.pending.emptyBody")} />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {approvals.map((a) =>
            a.kind === "question" ? <QuestionCard key={a.id} approval={a} chatTitle={titleOf(a.chatId)} /> : <RequestCard key={a.id} approval={a} chatTitle={titleOf(a.chatId)} />
          )}
          {memories.map((m) => (
            <MemoryCard key={m.id} memory={m} />
          ))}
          {receipts.map((r) => (
            <ReceiptCard key={`${r.approval.id}-${r.at}`} receipt={r} />
          ))}
          {expired.map((a) => (
            <ExpiredCard key={a.id} approval={a} />
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  sub: { paddingHorizontal: margin.list, paddingBottom: space.s },
  list: { gap: space.m, paddingHorizontal: margin.card, paddingVertical: space.l }
})

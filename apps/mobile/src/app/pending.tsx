// Notificações (spec 030 D9, FR-002; Doop "Mobile · Notificações"), replacing Pendências: "Esperando você" on top
// (requests, questions and tasks in Sua vez), the first one open and the rest behind "Mais N…", then today's history
// (tasks closed today, what this phone decided, requests that expired unanswered) and the memories an agent wants to
// keep. The count under the title is the one count (requests + questions + Sua vez).
import { formatTime, t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { type ComponentType, useCallback, useState } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { openChat, PlaceGate, useChats } from "../chats.tsx"
import { ExpiredCard, MemoryCard, QuestionCard, ReceiptCard, RequestCard, YourTurnRow } from "../decide.tsx"
import { useLink } from "../link.tsx"
import { PlaceTop } from "../nav.tsx"
import { usePending } from "../pending.tsx"
import { startOfDay } from "../agenda.ts"
import { closedSince, taskChat } from "../tasks.ts"
import { useTasks, useWaitingCount } from "../tasks-live.tsx"
import { color, margin, space } from "../theme.ts"
import { Button } from "../ui-buttons.tsx"
import { Empty, Notice, SkeletonRows } from "../ui-feedback.tsx"
import { Card, Row, Section } from "../ui-lists.tsx"
import { T } from "../ui-text.tsx"
import { agentName, type WaitingItem, waitingItems, waitingOn } from "../view.ts"

export default function Notifications() {
  return (
    <PlaceGate>
      <NotificationList />
    </PlaceGate>
  )
}

// Each kind of waiting item and how it draws.
type ItemProps<K extends WaitingItem["kind"]> = { item: Extract<WaitingItem, { kind: K }>; titleOf: (chatId: string) => string }
const WAITING: { [K in WaitingItem["kind"]]: ComponentType<ItemProps<K>> } = {
  approval: ({ item: { approval: a }, titleOf }) => (a.kind === "question" ? <QuestionCard approval={a} chatTitle={titleOf(a.chatId)} /> : <RequestCard approval={a} chatTitle={titleOf(a.chatId)} />),
  yourTurn: function YourTurn({ item: { task } }) {
    const { agents } = useLink()
    return (
      <Card>
        <YourTurnRow task={task} sub={`${t("mobile.tasks.group.yourTurn")} · ${agentName(agents, task.agentId)}`} from="pending" />
      </Card>
    )
  }
}
function WaitingView({ item, titleOf }: { item: WaitingItem; titleOf: (chatId: string) => string }) {
  const Draw = WAITING[item.kind] as ComponentType<{ item: WaitingItem; titleOf: (chatId: string) => string }>
  return <Draw item={item} titleOf={titleOf} />
}

function NotificationList() {
  const { chats } = useChats()
  const { team } = useLink()
  const { loaded, failed, approvals, others, memories, expired, receipts, refresh } = usePending()
  const tasks = useTasks()
  const count = useWaitingCount()
  const [more, setMore] = useState(false)
  useFocusEffect(
    useCallback(() => {
      refresh()
      tasks.reload()
    }, [refresh, tasks.reload])
  )

  const titleOf = (chatId: string) => chats?.find((c) => c.id === chatId)?.title || t("mobile.recent.untitled")
  const waiting = waitingItems(approvals, tasks.yourTurn)
  const shown = more ? waiting : waiting.slice(0, 1)

  const today = startOfDay()
  const closedToday = closedSince(tasks.closed, today)
  const expiredToday = expired.filter((a) => (a.decidedAt ?? a.expiresAt) >= today)
  const history = closedToday.length + receipts.length + expiredToday.length > 0
  const nothing = waiting.length === 0 && others.length === 0 && !history && memories.length === 0

  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.pending.title")} />
      {count > 0 && (
        <T kind="body" tone="muted" style={styles.sub}>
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
          {waiting.length > 0 && <Section title={t("mobile.pending.waiting")} count={waiting.length} />}
          {shown.map((w) => (
            <WaitingView key={w.key} item={w} titleOf={titleOf} />
          ))}
          {waiting.length > 1 && (
            <Button variant="ghost" label={more ? t("mobile.pending.less") : t("mobile.pending.more", { count: waiting.length - 1 })} onPress={() => setMore(!more)} />
          )}
          {others.length > 0 && (
            <T kind="small" tone="muted" accessibilityLiveRegion="polite">
              {t("mobile.chat.waitingOn", { names: waitingOn(others, team.people).join(", ") })}
            </T>
          )}
          {memories.map((m) => (
            <MemoryCard key={m.id} memory={m} />
          ))}
          {history && <Section title={t("mobile.tasks.tab.today")} />}
          {closedToday.length > 0 && (
            <Card divided inset={space.l}>
              {closedToday.map((x) => (
                <Row
                  key={x.id}
                  title={x.closed === "dropped" ? t("mobile.pending.taskDropped", { title: x.title }) : t("mobile.pending.taskDone", { title: x.title })}
                  sub={x.chatTitle || t("mobile.recent.untitled")}
                  time={formatTime(x.closedAt ?? x.updatedAt)}
                  onPress={() => openChat(taskChat(x), "pending")}
                />
              ))}
            </Card>
          )}
          {receipts.map((r) => (
            <ReceiptCard key={`${r.approval.id}-${r.at}`} receipt={r} />
          ))}
          {expiredToday.map((a) => (
            <ExpiredCard key={a.id} approval={a} />
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  sub: { paddingHorizontal: margin.list + space.xs, paddingBottom: space.s },
  list: { gap: space.s + 2, paddingHorizontal: margin.list, paddingBottom: space.l }
})

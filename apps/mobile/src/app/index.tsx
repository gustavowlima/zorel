// Início (frame 02), where the app opens: the greeting, pill badges for what's pending, at work and come in today
// (each only when it isn't zero), then "Needs you" with one request from Pendências ("See all {n}" when there are
// more), the chats at work now in one card, the two latest conversations in one card, and the box. A new account sees one "Start here" block with three ideas
// that fill the box. First-time tips (coachmark.tsx, tips.ts) point at the menu and at the box.
import type { Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native"
import { Coachmark, ExampleChips, useTips } from "../coachmark.tsx"
import { ChatRow, NewChatBox, openChat, PlaceGate, useChats } from "../chats.tsx"
import { MemoryCard, QuestionCard, RequestCard } from "../decide.tsx"
import { Face, toneOf } from "../face.tsx"
import { useLink } from "../link.tsx"
import { PlaceTop } from "../nav.tsx"
import { usePending } from "../pending.tsx"
import { useTasks, useWaitingCount } from "../tasks-live.tsx"
import { getToday } from "../server.ts"
import { color, face, margin, space } from "../theme.ts"
import { Notice, SkeletonRows } from "../ui-feedback.tsx"
import { Card, Pill, Row, Section } from "../ui-lists.tsx"
import { styles as ui } from "../ui-styles.ts"
import { T, type ViewRef } from "../ui-text.tsx"
import { EXAMPLES } from "../tips.ts"
import { homeFeed, orderRecent, partOfDay, workingNow } from "../view.ts"

const RECENT_ROWS = 2

export default function Home() {
  return (
    <PlaceGate>
      <HomeView />
    </PlaceGate>
  )
}

function HomeView() {
  const { device, statuses, agents, problem, live } = useLink()
  const { chats, failed, reload } = useChats()
  const pending = usePending()
  const tasks = useTasks()
  const count = useWaitingCount()
  const [ready, setReady] = useState<number | undefined>(undefined)
  const [fill, setFill] = useState<{ readonly text: string } | undefined>(undefined)
  const menuRef = useRef<ViewRef>(null)
  const composerRef = useRef<ViewRef>(null)
  const tips = useTips(chats !== undefined)
  const targets = { menu: menuRef, composer: composerRef } as const

  useFocusEffect(
    useCallback(() => {
      reload()
      pending.refresh()
      tasks.reload()
    }, [reload, pending.refresh, tasks.reload])
  )
  // What came in today (the routines' brief); the badge stays out when it can't be read.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the link comes back
  useEffect(() => {
    if (device) getToday(device).then((today) => setReady(today.found.length), () => setReady(undefined))
  }, [device, live])

  const working = workingNow(chats ?? [], statuses)
  const recent = orderRecent(chats ?? [], statuses)
    .filter((c) => statuses[c.id]?.state !== "running")
    .slice(0, RECENT_ROWS)
  const requests = pending.approvals.length + pending.memories.length
  const feed = homeFeed({ loaded: chats !== undefined && pending.loaded, pending: requests, working: working.length, recent: recent.length })
  const titleOf = (chatId: string) => chats?.find((c) => c.id === chatId)?.title || t("mobile.recent.untitled")
  const part = t(`mobile.home.${partOfDay(new Date().getHours())}`)
  const greeting = device?.person ? t("mobile.home.hello", { part, name: device.person }) : part
  const first = pending.approvals[0]

  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.home.title")} menuRef={menuRef} />
      {problem === "clock" ? (
        <Notice tone="danger" text={t("mobile.connect.error.clock")} />
      ) : failed && chats !== undefined ? (
        <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />
      ) : null}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <T kind="body" tone="muted" style={styles.greet}>
            {greeting}
          </T>
          {(count > 0 || working.length > 0 || (ready ?? 0) > 0) && (
            <View style={styles.badges}>
              {count > 0 && <Pill dot={color.warning} label={t("mobile.home.badge.pending", { count: count })} />}
              {working.length > 0 && <Pill dot={color.accent} label={t("mobile.home.badge.working", { count: working.length })} />}
              {ready !== undefined && ready > 0 && <Pill dot={color.success} label={t("mobile.home.badge.ready", { count: ready })} />}
            </View>
          )}
          {feed.kind === "loading" ? (
            <SkeletonRows count={3} label={t("mobile.recent.loading")} />
          ) : feed.kind === "start" ? (
            <Card style={styles.start}>
              <T kind="row" strong="semibold" accessibilityRole="header">
                {t("mobile.home.start.title")}
              </T>
              <T kind="small" tone="muted">
                {t("mobile.home.start.hint")}
              </T>
              <View style={styles.ideas}>
                <ExampleChips ids={EXAMPLES} onPick={(text) => setFill({ text })} />
              </View>
            </Card>
          ) : (
            <>
              {feed.pending && (
                <>
                  <Section title={t("mobile.home.needsYou")} action={requests > 1 ? { label: t("mobile.home.seeAll", { count: requests }), onPress: () => router.navigate("/pending") } : undefined} />
                  {first ? (
                    first.kind === "question" ? (
                      <QuestionCard approval={first} chatTitle={titleOf(first.chatId)} from="home" />
                    ) : (
                      <RequestCard approval={first} chatTitle={titleOf(first.chatId)} />
                    )
                  ) : pending.memories[0] ? (
                    <MemoryCard memory={pending.memories[0]} />
                  ) : null}
                </>
              )}
              {feed.working && (
                <>
                  <Section title={t("mobile.home.working")} count={working.length} />
                  <Card divided>
                    {working.map((c) => (
                      <WorkingRow key={c.id} chat={c} status={statuses[c.id]} />
                    ))}
                  </Card>
                </>
              )}
              {feed.recent && (
                <>
                  <Section title={t("mobile.recent.title")} action={{ label: t("mobile.home.seeRecent"), onPress: () => router.navigate("/recent") }} />
                  <Card divided>
                    {recent.map((c) => (
                      <ChatRow key={c.id} chat={c} status={statuses[c.id]} agents={agents} from="home" />
                    ))}
                  </Card>
                </>
              )}
            </>
          )}
        </ScrollView>
        <NewChatBox ref={composerRef} from="home" fill={fill} />
      </KeyboardAvoidingView>
      {tips.tip && tips.at !== undefined && (
        <Coachmark
          tip={tips.tip}
          at={tips.at}
          total={tips.total}
          target={targets[tips.tip.id]}
          onNext={tips.next}
          onBack={tips.back}
          onClose={tips.finish}
          onExample={(text) => setFill({ text })}
        />
      )}
    </View>
  )
}

// A chat at work now (frame 02): face with its ring, the chat, who and since when; the server's label is read after.
function WorkingRow({ chat, status }: { chat: Chat; status: ChatStatus | undefined }) {
  const { agents } = useLink()
  const agent = agents.find((a) => a.id === (status?.agentId ?? chat.agentIds[0]))
  const title = chat.title || t("mobile.recent.untitled")
  const sub = [agent?.name, status?.updatedAt ? formatAge(status.updatedAt) : undefined].filter(Boolean).join(" · ")
  return (
    <Row
      title={title}
      sub={sub}
      hint={status?.label || t("mobile.state.running")}
      onPress={() => openChat(chat.id, "home")}
      lead={<Face tone={agent ? toneOf(agent, agents) : 0} size={face.m} state="working" />}
    />
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { gap: space.s + 2, paddingHorizontal: margin.list, paddingBottom: space.l },
  greet: { paddingHorizontal: space.xs },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: space.s, paddingHorizontal: space.xs },
  start: { gap: space.s, padding: margin.card },
  ideas: { marginVertical: space.xs }
})

// Início (design spec §5.3, §11.1), where the app opens: the greeting, badges for what's pending, at work and come in
// today (each only when it isn't zero), then one request from Pendências ("See all {n}" when there are more), the chats
// at work now, the two latest conversations, and the box. A new account sees one "Start here" block with three ideas
// that fill the box. First-time tips point at the menu and at the box.
import type { Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { t } from "@zorel/i18n"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native"
import { ChatRow, NewChatBox, openChat, PlaceGate, useChats } from "../chats.tsx"
import { MemoryCard, QuestionCard, RequestCard } from "../decide.tsx"
import { Face, toneOf } from "../face.tsx"
import { Dot } from "../icons.tsx"
import { useLink } from "../link.tsx"
import { PlaceTop } from "../nav.tsx"
import { usePending } from "../pending.tsx"
import { getToday } from "../server.ts"
import { color, face, margin, radius, size, space } from "../theme.ts"
import { Tip, useTour } from "../tour.tsx"
import { Notice, SkeletonRows, T, styles as ui, type ViewRef } from "../ui.tsx"
import { homeFeed, orderRecent, partOfDay, workingNow } from "../view.ts"

const IDEAS = ["summarize", "message", "research"] as const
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
  const [ready, setReady] = useState<number | undefined>(undefined)
  const [fill, setFill] = useState<{ readonly text: string } | undefined>(undefined)
  const menuRef = useRef<ViewRef>(null)
  const composerRef = useRef<ViewRef>(null)
  const tour = useTour(chats !== undefined)

  useFocusEffect(
    useCallback(() => {
      reload()
      pending.refresh()
    }, [reload, pending.refresh])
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
      <PlaceTop title={t("mobile.home.title")} place="home" menuRef={menuRef} />
      {problem === "clock" ? (
        <Notice tone="danger" text={t("mobile.connect.error.clock")} />
      ) : failed && chats !== undefined ? (
        <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />
      ) : null}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.hello}>
            <T kind="body" tone="muted">
              {greeting}
            </T>
            <View style={styles.badges}>
              {pending.count > 0 && <Badge tone="warning" text={t("mobile.home.badge.pending", { count: pending.count })} />}
              {working.length > 0 && <Badge tone="accentText" text={t("mobile.home.badge.working", { count: working.length })} />}
              {ready !== undefined && ready > 0 && <Badge tone="success" text={t("mobile.home.badge.ready", { count: ready })} />}
            </View>
          </View>
          {feed.kind === "loading" ? (
            <SkeletonRows count={3} label={t("mobile.recent.loading")} />
          ) : feed.kind === "start" ? (
            <View style={styles.start}>
              <T kind="lead" strong="semibold" accessibilityRole="header">
                {t("mobile.home.start.title")}
              </T>
              <T kind="body" tone="muted">
                {t("mobile.home.start.hint")}
              </T>
              <View style={styles.ideas}>
                {IDEAS.map((idea) => {
                  const text = t(`mobile.home.start.${idea}`)
                  return (
                    <Pressable
                      key={idea}
                      accessibilityRole="button"
                      accessibilityLabel={text}
                      accessibilityHint={t("mobile.home.start.ideaHint")}
                      onPress={() => setFill({ text })}
                      style={({ pressed }) => [styles.idea, { opacity: pressed ? 0.8 : 1 }]}
                    >
                      <T kind="body">{text}</T>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ) : (
            <>
              {feed.pending && (
                <Section title={t("mobile.pending.title")} action={requests > 1 ? { label: t("mobile.home.seeAll", { count: requests }), onPress: () => router.navigate("/pending") } : undefined}>
                  {first ? (
                    first.kind === "question" ? (
                      <QuestionCard approval={first} chatTitle={titleOf(first.chatId)} from="home" />
                    ) : (
                      <RequestCard approval={first} chatTitle={titleOf(first.chatId)} />
                    )
                  ) : pending.memories[0] ? (
                    <MemoryCard memory={pending.memories[0]} />
                  ) : null}
                </Section>
              )}
              {feed.working && (
                <Section title={t("mobile.home.working")}>
                  {working.map((c) => (
                    <WorkingCard key={c.id} chat={c} status={statuses[c.id]} />
                  ))}
                </Section>
              )}
              {feed.recent && (
                <Section title={t("mobile.recent.title")} action={{ label: t("mobile.home.seeRecent"), onPress: () => router.navigate("/recent") }} flush>
                  {recent.map((c) => (
                    <ChatRow key={c.id} chat={c} status={statuses[c.id]} agents={agents} from="home" />
                  ))}
                </Section>
              )}
            </>
          )}
        </ScrollView>
        <NewChatBox ref={composerRef} from="home" fill={fill} />
      </KeyboardAvoidingView>
      {tour.next && <Tip id={tour.next} target={tour.next === "menu" ? menuRef : composerRef} onDone={() => tour.next && tour.done(tour.next)} />}
    </View>
  )
}

function Badge({ tone, text }: { tone: "warning" | "accentText" | "success"; text: string }) {
  return (
    <View style={styles.badge} accessible accessibilityLabel={text}>
      <Dot size={6} color={color[tone]} />
      <T kind="label" strong="semibold" tone="secondary">
        {text}
      </T>
    </View>
  )
}

function Section({ title, action, flush = false, children }: { title: string; action?: { label: string; onPress: () => void } | undefined; flush?: boolean; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <T kind="lead" strong="semibold" accessibilityRole="header" style={ui.grow}>
          {title}
        </T>
        {action && (
          <Pressable accessibilityRole="button" accessibilityLabel={action.label} hitSlop={space.m} onPress={action.onPress}>
            <T kind="body" strong="semibold" tone="accentText">
              {action.label}
            </T>
          </Pressable>
        )}
      </View>
      <View style={flush ? styles.flush : styles.cards}>{children}</View>
    </View>
  )
}

// A chat at work now: face 34 with its ring, the chat and what's happening (the server's label).
function WorkingCard({ chat, status }: { chat: Chat; status: ChatStatus | undefined }) {
  const { agents } = useLink()
  const agent = agents.find((a) => a.id === (status?.agentId ?? chat.agentIds[0]))
  const title = chat.title || t("mobile.recent.untitled")
  const label = status?.label || t("mobile.state.running")
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${agent?.name ?? ""}, ${label}`}
      onPress={() => openChat(chat.id, "home")}
      style={({ pressed }) => [styles.working, { opacity: pressed ? 0.85 : 1 }]}
    >
      <Face tone={agent ? toneOf(agent, agents) : 0} size={face.l} state="working" glow />
      <View style={ui.grow}>
        <T kind="lead" strong="semibold" numberOfLines={1}>
          {title}
        </T>
        <T kind="small" tone="accentText" numberOfLines={1}>
          {label}
        </T>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { gap: space.xxl, paddingVertical: space.l },
  hello: { gap: space.s, paddingHorizontal: margin.list },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  badge: { flexDirection: "row", alignItems: "center", gap: space.xs + 2, paddingHorizontal: space.s + 2, paddingVertical: space.xs, borderRadius: radius.round, backgroundColor: color.surface },
  section: { gap: space.m },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: margin.list },
  cards: { gap: space.m, paddingHorizontal: margin.card },
  flush: {},
  working: { flexDirection: "row", alignItems: "center", gap: space.m, padding: margin.card, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  start: { gap: space.m, marginHorizontal: margin.card, padding: margin.card, borderRadius: radius.empty, backgroundColor: color.surface },
  ideas: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  idea: { minHeight: size.touch, justifyContent: "center", paddingHorizontal: space.l, borderRadius: radius.round, backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderStrong }
})

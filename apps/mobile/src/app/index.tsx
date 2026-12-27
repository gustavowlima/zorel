// Início (frame 02), where the app opens: as on the desktop who answers, the greeting and what to do, a pill for what came
// in today (only when it isn't zero), then "Needs you" with one request from Pendências ("See all {n}" when there are
// more), the chats at work now in one card, the two latest conversations in one card, and the box. A new account sees one "Start here" block with three ideas
// that fill the box. First-time tips (coachmark.tsx, tips.ts) point at the menu and at the box.
import { t } from "@zorel/i18n"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native"
import { Coachmark, ExampleChips, useTips } from "../coachmark"
import { ChatRow, NewChatBox, PlaceGate, useChats, WorkingRow } from "../chats"
import { MemoryCard, QuestionCard, RequestCard } from "../decide"
import { Face, toneOf } from "../face"
import { FirstRun, useFirstRun } from "../first-run"
import { useLink } from "../link"
import { PlaceTop } from "../nav"
import { ProjectLine } from "../projects"
import { usePending } from "../pending"
import { useTasks } from "../tasks-live"
import { getToday } from "../server"
import { useProjects } from "../use-load"
import { color, face, margin, space } from "../theme"
import { Notice, SkeletonRows } from "../ui-feedback"
import { Card, Pill, Section } from "../ui-lists"
import { styles as ui } from "../ui-styles"
import { T, type ViewRef } from "../ui-text"
import { EXAMPLES } from "../tips"
import { homeFeed, newChatChoices, orderRecent, partOfDay, projectRows, workingNow } from "../view"

const RECENT_ROWS = 5
const PROJECT_ROWS = 3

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
  const projects = useProjects()
  const [ready, setReady] = useState<number | undefined>(undefined)
  const [fill, setFill] = useState<{ readonly text: string } | undefined>(undefined)
  const menuRef = useRef<ViewRef>(null)
  const composerRef = useRef<ViewRef>(null)
  const firstRun = useFirstRun(device?.deviceId)
  const tips = useTips(chats !== undefined && firstRun.done)
  const targets = { menu: menuRef, composer: composerRef } as const

  useFocusEffect(
    useCallback(() => {
      reload()
      pending.refresh()
      tasks.reload()
    }, [reload, pending.refresh, tasks.reload])
  )
  // What came in today (the routines' brief); the badge stays out when it can't be read.
  useEffect(() => {
    if (device) getToday(device).then((today) => setReady(today.found.length), () => setReady(undefined))
  }, [device, live])

  const working = workingNow(chats ?? [], statuses)
  const recent = orderRecent(chats ?? [], statuses)
    .filter((c) => statuses[c.id]?.state !== "running")
    .slice(0, RECENT_ROWS)
  const projectList = projectRows(projects.data ?? [], chats ?? [], statuses)
  const requests = pending.approvals.length + pending.memories.length
  const feed = homeFeed({ loaded: chats !== undefined && pending.loaded, pending: requests, working: working.length, recent: recent.length })
  const titleOf = (chatId: string) => chats?.find((c) => c.id === chatId)?.title || t("mobile.recent.untitled")
  const greeting = device?.person ? t("mobile.home.hello", { part: t(`mobile.home.${partOfDay(new Date().getHours())}`), name: device.person }) : t("home.title")
  const answers = newChatChoices(chats ?? [], agents)[0]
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
          <View style={styles.greet}>
            {answers && <Face name={answers.name} tone={toneOf(answers, agents)} size={face.xl} />}
            <View style={ui.grow}>
              <T kind="title" strong="semibold" accessibilityRole="header">
                {greeting}
              </T>
              <T kind="body" tone="secondary">
                {t("mobile.home.write")}
              </T>
            </View>
          </View>
          {ready !== undefined && ready > 0 && (
            <View style={styles.badges}>
              <Pill dot={color.success} label={t("mobile.home.badge.ready", { count: ready })} />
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
              {projectList.length > 0 && (
                <>
                  <Section title={t("mobile.projects.title")} action={{ label: t("mobile.projects.seeAll"), onPress: () => router.navigate("/projects") }} />
                  <Card divided>
                    {projectList.slice(0, PROJECT_ROWS).map((row) => (
                      <ProjectLine key={row.project.id} row={row} />
                    ))}
                  </Card>
                </>
              )}
            </>
          )}
        </ScrollView>
        <NewChatBox ref={composerRef} from="home" fill={fill} />
      </KeyboardAvoidingView>
      {device && live && chats !== undefined && <FirstRun key={device.deviceId} open={firstRun.open} onClose={firstRun.finish} onDraft={(text) => setFill({ text })} hasAgent={newChatChoices(chats, agents).length > 0} />}
      {firstRun.done && tips.tip && tips.at !== undefined && (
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { gap: space.s + 2, paddingHorizontal: margin.list, paddingBottom: space.l },
  greet: { flexDirection: "row", alignItems: "center", gap: space.m, paddingHorizontal: space.xs, paddingVertical: space.s },
  badges: { flexDirection: "row", paddingHorizontal: space.xs },
  start: { gap: space.s, padding: margin.card },
  ideas: { marginVertical: space.xs }
})

// Tarefas (spec 030 D10, US3; Doop "Mobile · Tarefas"): list only on the phone. Hoje (open tasks), Todas (open plus the
// last days' done ones) and Agendados (routines with their next run). Open tasks are grouped by live state (tasks.ts):
// Sua vez with Revisar · Concluir, Precisa de você, Bloqueadas, Trabalhando… A row opens the task's channel. Opened from a
// channel's options page with `chat`, it shows that channel's tasks only.
import type { Suggestion, Task } from "@zorel/contracts"
import { formatTime, t } from "@zorel/i18n"
import { router, useFocusEffect, useLocalSearchParams } from "expo-router"
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { Alert, Pressable, StyleSheet, View } from "react-native"
import { openChat, PlaceGate, useChats } from "../chats"
import { CalendarGlyph, Plus } from "../icons"
import { YourTurnRow } from "../decide"
import { useLink } from "../link"
import { BackTop, PlaceTop } from "../nav"
import { PlaceScroll } from "../place-scroll"
import { usePending } from "../pending"
import { hideSuggestion, listSuggestions, startSuggestion, startTask } from "../server"
import { awaited, doneInDays, groupTasks, isPlanned, suggestionExpiry, suggestionLive, taskChat, type TaskState } from "../tasks"
import { useTasks } from "../tasks-live"
import { useLoad, useRoutines } from "../use-load"
import { color, space } from "../theme"
import { Button, IconButton } from "../ui-buttons"
import { Segments } from "../ui-controls"
import { Empty, SkeletonRows } from "../ui-feedback"
import { Card, Row, Section } from "../ui-lists"
import { T, type Tone } from "../ui-text"
import { agentName, newChatChoices } from "../view"

type Tab = "today" | "all" | "scheduled"
const DONE_DAYS = 7

const GROUP: Record<TaskState, { title: () => string; tone: Tone }> = {
  yourTurn: { title: () => t("mobile.tasks.group.yourTurn"), tone: "accentText" },
  needsYou: { title: () => t("mobile.tasks.group.needsYou"), tone: "warning" },
  blocked: { title: () => t("mobile.tasks.group.blocked"), tone: "danger" },
  working: { title: () => t("mobile.tasks.group.working"), tone: "accentText" },
  waiting: { title: () => t("mobile.tasks.group.waiting"), tone: "muted" },
  queued: { title: () => t("mobile.tasks.group.queued"), tone: "dim" }
}

export default function Tasks() {
  return (
    <PlaceGate>
      <TaskList />
    </PlaceGate>
  )
}

function TaskList() {
  const { chat } = useLocalSearchParams<{ chat?: string }>()
  const { device, statuses, agents, live } = useLink()
  const pending = usePending()
  const tasks = useTasks()
  const { chats } = useChats()
  const [tab, setTab] = useState<Tab>("today")
  const routines = useRoutines()
  const offered = useLoad(listSuggestions, [], { focus: true })
  // Expiry is checked when this renders or reads again, never on a timer.
  const now = Date.now()
  const suggestions = (offered.data ?? []).filter((x) => x.state === "open" && suggestionLive(x, now))
  // The engine's "tasks" change reads the suggestions again with the tasks.
  const reloadSuggestions = offered.reload
  useEffect(() => live?.changes((c) => {
      if (c.list === "tasks") reloadSuggestions()
    }), [live, reloadSuggestions])
  useFocusEffect(
    useCallback(() => {
      pending.refresh()
      tasks.reload()
    }, [pending.refresh, tasks.reload])
  )
  // Iniciar: the agent used last takes it in a new private channel, which opens. Ocultar: never comes back.
  const start = (x: Suggestion) => {
    const agent = newChatChoices(chats ?? [], agents)[0]
    if (!device || !agent) return
    startSuggestion(device, x.id, agent.id).then(
      (r) => {
        tasks.reload()
        openChat(r.chatId, "tasks")
      },
      () => Alert.alert(t("mobile.tasks.startFailed"))
    )
  }
  // Iniciar on a planned task: it gets its own chat, which opens.
  const startPlanned = (x: Task) => {
    if (!device) return
    startTask(device, x.id).then(
      (r) => {
        tasks.reload()
        openChat(taskChat(r), "tasks")
      },
      () => Alert.alert(t("mobile.tasks.startFailed"))
    )
  }
  const hide = (x: Suggestion) => {
    if (device) hideSuggestion(device, x.id).then(offered.reload, offered.reload)
  }

  const mine = (x: Task) => !chat || x.chatId === chat || x.taskChatId === chat
  const asking = useMemo(() => new Set(pending.approvals.map((a) => a.chatId)), [pending.approvals])
  const groups = groupTasks(tasks.open.filter(mine), statuses, asking, tasks.running)
  const done = doneInDays(tasks.closed.filter(mine), DONE_DAYS)
  const sub = (x: Task) => t("mobile.tasks.by", { agent: agentName(agents, x.agentId), chat: x.chatTitle || t("mobile.recent.untitled") })
  // What it waits for goes beside the agent, before the channel: the end of the line is what a phone cuts.
  const waitingSub = (x: Task) => {
    const on = awaited(x, statuses, tasks.running)
    if (!on) return sub(x)
    const waits = "until" in on ? t("mobile.tasks.waitsUntil", { time: formatTime(on.until) }) : t("mobile.tasks.waitsFor", { what: "why" in on ? on.why : on.mates.map((id) => agentName(agents, id)).join(", ") })
    const agent = `${agentName(agents, x.agentId)} · ${waits}`
    return t("mobile.tasks.by", { agent, chat: x.chatTitle || t("mobile.recent.untitled") })
  }
  const open = (x: Task) => openChat(taskChat(x), "tasks")

  const add = (
    <IconButton label={t("mobile.tasks.new")} onPress={() => router.push({ pathname: "/new-task", params: chat ? { chat } : {} })}>
      <Plus size={18} color={color.secondary} />
    </IconButton>
  )
  const tabs = [
    { id: "today" as const, label: t("mobile.tasks.tab.today") },
    { id: "all" as const, label: t("mobile.tasks.tab.all") },
    { id: "scheduled" as const, label: t("mobile.tasks.tab.scheduled") }
  ]
  const showSuggestions = tab === "today" && !chat && suggestions.length > 0
  const scheduled = (routines.data ?? []).filter((r) => r.enabled && r.nextRunAt !== null).sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0))

  return (
    <View style={styles.screen}>
      {chat ? <BackTop place={t("mobile.channel.options")} title={t("mobile.tasks.title")} actions={add} /> : <PlaceTop title={t("mobile.tasks.title")} actions={add} />}
      <View style={styles.tabs}>
        <Segments items={tabs} value={tab} onChange={setTab} />
      </View>
      {tab === "scheduled" ? (
        routines.data === undefined && !routines.failed ? (
          <SkeletonRows count={3} label={t("mobile.tasks.loading")} />
        ) : scheduled.length === 0 ? (
          <Empty scene="agenda" title={t("mobile.tasks.scheduledEmpty")} />
        ) : (
          <PlaceScroll>
            <Card divided>
              {scheduled.map((r) => (
                <Row key={r.id} title={r.name} sub={t("mobile.tasks.next", { time: formatTime(r.nextRunAt ?? 0) })} />
              ))}
            </Card>
          </PlaceScroll>
        )
      ) : !pending.loaded && !pending.failed ? (
        <SkeletonRows count={4} label={t("mobile.tasks.loading")} />
      ) : groups.length === 0 && (tab === "today" || done.length === 0) && !showSuggestions ? (
        <Empty scene="tasks" title={t("mobile.tasks.emptyTitle")} body={t("mobile.tasks.emptyBody")} />
      ) : (
        <PlaceScroll>
          {groups.map((g) => (
            <View key={g.state} style={styles.group}>
              <Section title={GROUP[g.state].title()} count={g.tasks.length} />
              <Card divided>
                {g.tasks.map((x) =>
                  g.state === "yourTurn" ? <YourTurnRow key={x.id} task={x} sub={sub(x)} from="tasks" /> : (
                    <Row
                      key={x.id}
                      title={x.title}
                      sub={g.state === "waiting" ? waitingSub(x) : sub(x)}
                      subTone={GROUP[g.state].tone}
                      onPress={() => open(x)}
                      trailing={isPlanned(x) ? <Button compact variant="secondary" label={t("mobile.tasks.start")} onPress={() => startPlanned(x)} /> : undefined}
                    />
                  )
                )}
              </Card>
            </View>
          ))}
          {showSuggestions && (
            <View style={styles.group}>
              <Section title={`${t("mobile.tasks.suggestions")} · ${t("mobile.tasks.suggestionsNote")}`} />
              <Card divided>
                {suggestions.map((x) => (
                  <Row
                    key={x.id}
                    title={x.title}
                    lead={SUGGESTION_ICONS[x.kind ?? ""]?.()}
                    sub={[x.connector, x.detail, suggestionExpiry(x, now, (at) => t("mobile.tasks.suggestUntil", { time: formatTime(at, now) }), (minutes) => t("mobile.tasks.suggestSoon", { minutes }))].filter(Boolean).join(" · ")}
                    trailing={
                      <View style={styles.suggest}>
                        <Button compact variant="secondary" label={t("mobile.tasks.start")} onPress={() => start(x)} />
                        <Pressable accessibilityRole="button" accessibilityLabel={`${t("mobile.tasks.hide")}, ${x.title}`} hitSlop={space.s} onPress={() => hide(x)}>
                          <T kind="small" tone="muted">
                            {t("mobile.tasks.hide")}
                          </T>
                        </Pressable>
                      </View>
                    }
                  />
                ))}
              </Card>
            </View>
          )}
          {tab === "all" && done.length > 0 && (
            <View style={styles.group}>
              <Section title={t("mobile.tasks.group.done")} count={done.length} />
              <Card divided>
                {done.map((x) => (
                  <Row key={x.id} title={x.title} sub={sub(x)} time={formatTime(x.closedAt ?? x.updatedAt)} onPress={() => open(x)} />
                ))}
              </Card>
            </View>
          )}
        </PlaceScroll>
      )}
    </View>
  )
}

// A suggestion's `kind` picks its icon; a kind not listed has none.
const SUGGESTION_ICONS: Record<string, () => ReactNode> = { meeting_soon: () => <CalendarGlyph />, meeting_ended: () => <CalendarGlyph /> }

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  tabs: { paddingHorizontal: space.l, paddingBottom: space.s },
  group: { gap: space.s + 2 },
  suggest: { alignItems: "center", gap: space.xs }
})

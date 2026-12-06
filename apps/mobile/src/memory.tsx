// Memória on the phone (frame 12): Fatos or Habilidades, a search, then what is kept about the person and what each agent
// (or project) kept, one card each, a FactRow per memory: the text, who kept it, where and when, the pin when it is
// always in context, and Desfazer on one learned today. Pressing an older one asks to forget it; what was forgotten
// sits last and can be kept again. A pending memory waits in Pendências.
import type { Memory, Project } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native"
import { PlaceGate, useChats } from "./chats.tsx"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { groupsOf, memoryRows, type Seen } from "./memory-list.ts"
import { PlaceTop } from "./nav.tsx"
import { PlaceScreen, PlaceScroll } from "./place-scroll.tsx"
import { listMemories, listProjects, setMemoryState, statusOf } from "./server.ts"
import { color, face, radius, size, space, type } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Segments } from "./ui-controls.tsx"
import { Empty, Notice, SkeletonRows } from "./ui-feedback.tsx"
import { Card, Section } from "./ui-lists.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"

type Data = { readonly memories: ReadonlyArray<Memory>; readonly projects: ReadonlyArray<Project> }
type Settled = "done" | "refused"
type Tab = "fact" | "skill"
const DAY = 86_400_000

export default function MemoryScreen() {
  return (
    <PlaceGate>
      <MemoryList />
    </PlaceGate>
  )
}

// The memories and the projects that name their scopes, read from the server; a change moves the row in place.
function useMemories() {
  const { device, report } = useLink()
  const [data, setData] = useState<Data | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const reload = useCallback(() => {
    if (!device) return
    Promise.all([listMemories(device), listProjects(device)]).then(
      ([memories, projects]) => {
        setData({ memories, projects })
        setFailed(false)
      },
      (e: unknown) => {
        report(e)
        setFailed(true)
      }
    )
  }, [device, report])
  const settle = useCallback(
    async (id: string, state: "active" | "forgotten"): Promise<Settled> => {
      if (!device) throw new Error("zorel: no device")
      try {
        await setMemoryState(device, id, state)
      } catch (e) {
        const status = statusOf(e)
        // A phone's session not allowed to change memories: decided on the computer instead (as in Pendências).
        if (status === 401 || status === 403 || status === 404) return "refused"
        report(e)
        throw e
      }
      setData((d) => d && { ...d, memories: d.memories.map((m) => (m.id === id ? { ...m, state } : m)) })
      return "done"
    },
    [device, report]
  )
  return { data, failed, reload, settle }
}

function MemoryList() {
  const { agents } = useLink()
  const { chats } = useChats()
  const { data, failed, reload, settle } = useMemories()
  useFocusEffect(useCallback(() => reload(), [reload]))
  const [tab, setTab] = useState<Tab>("fact")
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState<string | undefined>(undefined)
  const [refused, setRefused] = useState(false)
  const [offline, setOffline] = useState(false)
  const act = (m: Memory) => {
    setBusy(m.id)
    setRefused(false)
    setOffline(false)
    settle(m.id, m.state === "active" ? "forgotten" : "active").then(
      (r) => {
        setBusy(undefined)
        if (r === "refused") setRefused(true)
      },
      () => {
        setBusy(undefined)
        setOffline(true)
      }
    )
  }
  const askForget = (m: Memory) =>
    Alert.alert(t("mobile.memory.forgetTitle"), t("mobile.memory.forgetBody"), [
      { text: t("mobile.cancel"), style: "cancel" },
      { text: t("mobile.memory.forget"), style: "destructive", onPress: () => act(m) }
    ])
  const q = query.trim().toLocaleLowerCase()
  const matches = (m: Memory) => m.kind === tab && (!q || `${m.title} ${m.text}`.toLocaleLowerCase().includes(q))
  const rows = data ? memoryRows(data.memories.filter(matches)) : undefined
  const groups = rows && data ? groupsOf(rows.kept, agents, data.projects) : []
  const chatTitle = (id: string | null) => (id ? chats?.find((c) => c.id === id)?.title : undefined)
  // Who wrote or kept it · where · when. In an agent's own section the agent goes without saying.
  const origin = (m: Memory, seen: Seen) => {
    const age = formatAge(m.createdAt)
    const keeper = m.agentId ? agents.find((a) => a.id === m.agentId) : undefined
    const who =
      m.origin === "manual"
        ? t("mobile.memory.youWrote", { age })
        : keeper && seen.kind !== "agent"
          ? t("mobile.memory.agentKept", { name: keeper.name, age })
          : t("mobile.memory.kept", { age })
    const chat = chatTitle(m.chatId)
    return chat ? `${who} · ${t("mobile.memory.inChat", { chat })}` : who
  }
  const heading = (seen: Seen) => {
    if (seen.kind === "all") return { title: t("mobile.memory.aboutYou"), agent: undefined }
    return { title: seen.name, agent: seen.kind === "agent" ? agents.find((a) => a.name === seen.name) : undefined }
  }
  const now = Date.now()
  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.memory.title")} />
      {refused ? <Notice tone="warning" text={t("mobile.memory.refused")} /> : null}
      {offline ? <Notice tone="danger" text={t("mobile.memory.offline")} /> : null}
      {data === undefined && !failed ? (
        <SkeletonRows count={4} label={t("mobile.memory.loading")} />
      ) : data === undefined ? (
        <Empty title={t("mobile.memory.failed")}>
          <Button label={t("mobile.memory.retry")} onPress={reload} variant="secondary" />
        </Empty>
      ) : (
        <PlaceScroll>
          <Segments
            items={[
              { id: "fact", label: t("mobile.memory.facts") },
              { id: "skill", label: t("mobile.memory.skills") }
            ]}
            value={tab}
            onChange={setTab}
          />
          <TextInput
            accessibilityLabel={t("mobile.memory.search")}
            placeholder={t("mobile.memory.search")}
            placeholderTextColor={color.dim}
            selectionColor={color.accent}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            style={styles.search}
          />
          {groups.length === 0 && rows?.forgotten.length === 0 ? (
            q ? (
              <T kind="body" tone="muted" style={ui.center}>
                {t("mobile.memory.noMatch")}
              </T>
            ) : (
              <Empty title={t("mobile.memory.emptyTitle")} body={t("mobile.memory.emptyBody")} />
            )
          ) : null}
          {groups.map((g) => {
            const { title, agent } = heading(g.seen)
            return (
              <View key={g.key} style={styles.group}>
                <View style={styles.head}>
                  {agent ? <Face name={agent.name} tone={toneOf(agent, agents)} size={face.xs} /> : null}
                  <View style={ui.grow}>
                    <Section title={title} count={g.items.length} />
                  </View>
                </View>
                <Card divided inset={space.l}>
                  {g.items.map((m) => {
                    const fresh = m.origin === "auto" && now - m.createdAt < DAY
                    return (
                      <FactRow
                        key={m.id}
                        memory={m}
                        origin={origin(m, g.seen)}
                        onPress={fresh ? undefined : () => askForget(m)}
                        action={fresh ? <Button label={t("mobile.memory.undo")} onPress={() => act(m)} variant="ghost" compact busy={busy === m.id} /> : undefined}
                      />
                    )
                  })}
                </Card>
              </View>
            )
          })}
          {rows && rows.forgotten.length > 0 ? (
            <View style={styles.group}>
              <Section title={t("mobile.memory.forgotten")} count={rows.forgotten.length} />
              <Card divided inset={space.l}>
                {rows.forgotten.map((m) => (
                  <FactRow
                    key={m.id}
                    memory={m}
                    muted
                    origin={formatAge(m.createdAt)}
                    action={<Button label={t("mobile.memory.keep")} onPress={() => act(m)} variant="link" compact busy={busy === m.id} />}
                  />
                ))}
              </Card>
            </View>
          ) : null}
        </PlaceScroll>
      )}
    </PlaceScreen>
  )
}

// FactRow (canvas cqettxk86i): the memory (a skill's title, else its text) over the muted origin line, its action, and the
// pin in blue when it is always in context.
function FactRow({ memory: m, origin, action, onPress, muted = false }: { memory: Memory; origin: string; action?: React.ReactNode; onPress?: (() => void) | undefined; muted?: boolean }) {
  const text = m.kind === "skill" && m.title ? m.title : m.text
  const label = [text, origin, m.essential ? t("mobile.memory.pinned") : undefined].filter(Boolean).join(", ")
  const body = (
    <>
      <View style={ui.grow}>
        <T kind="body" tone={muted ? "muted" : "text"} selectable={!onPress}>
          {text}
        </T>
        <T kind="small" tone="muted">
          {origin}
        </T>
      </View>
      {action}
      {m.essential ? <Pin /> : null}
    </>
  )
  if (!onPress)
    return (
      <View accessible={!action} accessibilityLabel={action ? undefined : label} style={styles.fact}>
        {body}
      </View>
    )
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t("mobile.memory.forgetTitle")}
      onPress={onPress}
      style={({ pressed }) => [styles.fact, pressed && { backgroundColor: color.fillFaint }]}
    >
      {body}
    </Pressable>
  )
}

// The pin of an always-in-context memory: a filled head on a short stem, in the accent text blue.
function Pin() {
  return (
    <View style={styles.pin}>
      <View style={styles.pinHead} />
      <View style={styles.pinStem} />
    </View>
  )
}

const styles = StyleSheet.create({
  group: { gap: space.m },
  head: { flexDirection: "row", alignItems: "center", gap: space.s, paddingLeft: space.xs },
  search: { ...type.body, minHeight: size.cardButton, paddingHorizontal: space.l, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border, color: color.text },
  fact: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.row, paddingVertical: space.s + 2, paddingLeft: space.l, paddingRight: space.m },
  pin: { width: size.touch / 2, alignItems: "center" },
  pinHead: { width: space.s + 2, height: space.m, borderTopLeftRadius: space.xs, borderTopRightRadius: space.xs, backgroundColor: color.accentText },
  pinStem: { width: 2, height: space.s - 2, backgroundColor: color.accentText }
})

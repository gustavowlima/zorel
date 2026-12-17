// Memória on the phone (frame 12): Fatos or Habilidades, a search, then what is kept about the person and what each agent
// (or project) kept, one card each, a FactRow per memory: the text, who kept it, where and when, the pin when it is
// always in context, and Desfazer on one learned today. Pressing an older one asks to forget it; what was forgotten
// sits last and can be kept again. A pending memory waits in Pendências.
import type { Memory, Project } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native"
import { PlaceGate, useChats } from "./chats"
import { Face, toneOf } from "./face"
import { useLink } from "./link"
import { groupsOf, memoryRows, seenBy, type Seen } from "./memory-list"
import { MemoryGraph, MemoryPages } from "./memory-views"
import { PlaceTop } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { listMemories, listProjects, statusOf, updateMemory } from "./server"
import { color, face, radius, size, space, type } from "./theme"
import { Button } from "./ui-buttons"
import { Segments } from "./ui-controls"
import { Empty, Notice, SkeletonRows } from "./ui-feedback"
import { Card, Section } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"

type Data = { readonly memories: ReadonlyArray<Memory>; readonly projects: ReadonlyArray<Project> }
type Settled = "done" | "refused"
type Tab = "fact" | "map" | "pages" | "skill"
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
    async (id: string, patch: Partial<Pick<Memory, "state" | "essential">>): Promise<Settled> => {
      if (!device) throw new Error("zorel: no device")
      try {
        const updated = await updateMemory(device, id, patch)
        setData((d) => d && { ...d, memories: d.memories.map((m) => (m.id === id ? updated : m)) })
      } catch (e) {
        const status = statusOf(e)
        // A phone's session not allowed to change memories: decided on the computer instead (as in Pendências).
        if (status === 401 || status === 403 || status === 404) return "refused"
        report(e)
        throw e
      }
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
  const [undo, setUndo] = useState<Memory>()
  const owner = useCallback((scope: string) => {
    const seen = seenBy(scope, agents, data?.projects ?? [])
    return seen.kind === "all" ? (scope === "user" ? t("mobile.memory.aboutYou") : scope) : seen.name
  }, [agents, data?.projects])
  const act = (m: Memory, patch: Partial<Pick<Memory, "state" | "essential">> = { state: m.state === "active" ? "forgotten" : "active" }) => {
    if (busy) return
    setBusy(m.id)
    setRefused(false)
    setOffline(false)
    settle(m.id, patch).then(
      (r) => {
        setBusy(undefined)
        if (r === "refused") setRefused(true)
        else if (patch.state) setUndo(patch.state === "forgotten" ? m : undefined)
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
  const groups = rows && data ? groupsOf(rows.kept.filter((m) => !m.essential), agents, data.projects) : []
  const pinned = rows?.kept.filter((m) => m.essential) ?? []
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
      {undo && <Notice tone="info" text={t("memory.forgot")} action={{ label: t("memory.undo"), onPress: () => act(undo, { state: "active" }) }} />}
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
              { id: "map", label: t("memory.map") },
              { id: "pages", label: t("memory.pages") },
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
          {tab === "map" ? <MemoryGraph query={q} owner={owner} memories={data.memories} /> : tab === "pages" ? <MemoryPages query={q} owner={owner} /> : <>
          {pinned.length > 0 && <>
            <Section title={t("memory.alwaysTitle")} count={pinned.length} />
            <Card divided>
              {pinned.map((m) => <FactRow key={m.id} memory={m} origin={owner(m.scope)} onPress={() => askForget(m)} action={<Button compact variant="ghost" label={t("memory.unpin")} busy={busy === m.id} onPress={() => act(m, { essential: false })} />} />)}
            </Card>
          </>}
          {pinned.length === 0 && groups.length === 0 && rows?.forgotten.length === 0 ? (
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
                        action={fresh
                          ? <Button label={t("mobile.memory.undo")} onPress={() => act(m)} variant="ghost" compact busy={busy === m.id} />
                          : <Button label={t("pages.pin")} onPress={() => act(m, { essential: true })} variant="ghost" compact busy={busy === m.id} />}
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
          </>}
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
      <T kind="body" tone={muted ? "muted" : "text"} selectable={!onPress}>
        {text}
      </T>
      <T kind="small" tone="muted">
        {origin}
      </T>
    </>
  )
  return (
    <View style={styles.fact}>
      {onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t("mobile.memory.forgetTitle")} onPress={onPress} style={ui.grow}>
          {body}
        </Pressable>
      ) : <View style={ui.grow} accessible accessibilityLabel={label}>{body}</View>}
      {action}
      {m.essential && <Pin />}
    </View>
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

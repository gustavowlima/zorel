// Memória on the phone (the first slice of the desktop's Memória): what the agents kept from you and the work, and what was
// forgotten. A kept one can be forgotten and a forgotten one kept again; a pending one waits in Pendências.
import type { Memory, Project } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { FlatList, StyleSheet, View } from "react-native"
import { PlaceGate } from "./chats.tsx"
import { useLink } from "./link.tsx"
import { memoryRows, type Seen, seenBy } from "./memory-list.ts"
import { PlaceTop } from "./nav.tsx"
import { listMemories, listProjects, setMemoryState, statusOf } from "./server.ts"
import { color, margin, radius, space } from "./theme.ts"
import { Button, Empty, Notice, SkeletonRows, T } from "./ui.tsx"

type Data = { readonly memories: ReadonlyArray<Memory>; readonly projects: ReadonlyArray<Project> }
type Settled = "done" | "refused"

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

type Item =
  | { readonly key: string; readonly kind: "heading"; readonly label: string }
  | { readonly key: string; readonly kind: "memory"; readonly memory: Memory; readonly seen: Seen; readonly kept: boolean }

function MemoryList() {
  const { agents } = useLink()
  const { data, failed, reload, settle } = useMemories()
  useFocusEffect(useCallback(() => reload(), [reload]))
  const [busy, setBusy] = useState<string | undefined>(undefined)
  const [refused, setRefused] = useState(false)
  const [offline, setOffline] = useState(false)
  const act = (m: Memory) => {
    const kept = m.state === "active"
    setBusy(m.id)
    setRefused(false)
    setOffline(false)
    settle(m.id, kept ? "forgotten" : "active").then(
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
  const rows = data ? memoryRows(data.memories) : undefined
  const items: Item[] = []
  const add = (label: string, list: ReadonlyArray<Memory>, kept: boolean) => {
    if (list.length === 0) return
    items.push({ key: `h-${kept}`, kind: "heading", label })
    for (const m of list) items.push({ key: m.id, kind: "memory", memory: m, seen: seenBy(m.scope, agents, data?.projects ?? []), kept })
  }
  if (rows) {
    add(t("mobile.memory.kept"), rows.kept, true)
    add(t("mobile.memory.forgotten"), rows.forgotten, false)
  }
  const empty = rows !== undefined && items.length === 0
  return (
    <View style={styles.screen}>
      <PlaceTop title={t("memory.title")} place="memory" />
      {refused ? <Notice tone="warning" text={t("mobile.memory.refused")} /> : null}
      {offline ? <Notice tone="danger" text={t("mobile.memory.offline")} /> : null}
      {data === undefined && !failed ? (
        <SkeletonRows count={4} label={t("mobile.memory.loading")} />
      ) : data === undefined ? (
        <Empty title={t("mobile.memory.failed")}>
          <Button label={t("mobile.memory.retry")} onPress={reload} variant="secondary" />
        </Empty>
      ) : empty ? (
        <Empty title={t("mobile.memory.emptyTitle")} body={t("mobile.memory.emptyBody")} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.key}
          renderItem={({ item }) =>
            item.kind === "heading" ? (
              <T kind="label" strong="semibold" tone="muted" style={styles.heading}>
                {item.label}
              </T>
            ) : (
              <MemoryRow memory={item.memory} seen={item.seen} kept={item.kept} busy={busy === item.memory.id} onAct={() => act(item.memory)} />
            )
          }
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </View>
  )
}

function seenLabel(seen: Seen): string {
  if (seen.kind === "agent") return t("mobile.memory.scopeAgent", { name: seen.name })
  if (seen.kind === "project") return t("mobile.memory.scopeProject", { name: seen.name })
  return t("mobile.memory.scopeAll")
}

function MemoryRow({ memory: m, seen, kept, busy, onAct }: { memory: Memory; seen: Seen; kept: boolean; busy: boolean; onAct: () => void }) {
  return (
    <View style={styles.row}>
      {m.kind === "skill" && m.title ? (
        <T kind="lead" strong="semibold" selectable>
          {m.title}
        </T>
      ) : null}
      <T kind="body" tone={kept ? "text" : "muted"} selectable>
        {m.text}
      </T>
      <View style={styles.foot}>
        <T kind="small" tone="dim" style={styles.caption}>
          {seenLabel(seen)}
        </T>
        <Button label={kept ? t("mobile.memory.forget") : t("mobile.memory.keep")} onPress={onAct} variant="secondary" compact busy={busy} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingTop: space.m, paddingBottom: space.xl },
  heading: { marginHorizontal: margin.list, marginTop: space.m, marginBottom: space.s },
  row: {
    marginHorizontal: margin.list,
    marginBottom: space.s,
    padding: margin.card,
    gap: space.s,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border
  },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s },
  caption: { flex: 1, minWidth: 0 }
})

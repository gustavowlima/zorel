// Recentes (design spec §5.4): the conversations this person sees, waiting on you first, then at work, then newest.
// Each row: the agent's face (ring when working, amber dot when waiting), title, time, a state line when there's news,
// the preview with who wrote it, and a blue dot when unread. The box at the bottom starts a new conversation.
import type { Agent, Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { Redirect, router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native"
import { Composer } from "../composer.tsx"
import { Face, toneOf } from "../face.tsx"
import { Dot } from "../icons.tsx"
import { useLink } from "../link.tsx"
import { PlaceTop } from "../nav.tsx"
import { createChat, listChats } from "../server.ts"
import { color, face, margin, space } from "../theme.ts"
import { Tip, useTour } from "../tour.tsx"
import { Button, Empty, Notice, SkeletonRows, T, styles as ui, type ViewRef } from "../ui.tsx"
import { newChatChoices, orderRecent, previewOf, rowAgent, rowState } from "../view.ts"
import { WhoAnswers } from "../who.tsx"

const RETRY_MS = 5000

export default function Recent() {
  const { device, statuses, agents, live, removed, problem, chatsChanged, report, forget, team } = useLink()
  const [chats, setChats] = useState<ReadonlyArray<Chat> | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const menuRef = useRef<ViewRef>(null)
  const composerRef = useRef<ViewRef>(null)
  const tour = useTour(chats !== undefined)

  const load = useCallback(() => {
    if (!device) return
    listChats(device).then(
      (list) => {
        setChats(list)
        setFailed(false)
      },
      (e: unknown) => {
        report(e)
        setFailed(true)
      }
    )
  }, [device, report])

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when someone changed the list or the link came back
  useEffect(load, [load, chatsChanged, live])
  useFocusEffect(load)
  // Offline with the list already here: keep showing it and try again.
  useEffect(() => {
    if (!failed || chats === undefined) return
    const timer = setTimeout(load, RETRY_MS)
    return () => clearTimeout(timer)
  }, [failed, chats, load])

  if (device === undefined) return <View style={styles.screen} />
  if (device === null) return <Redirect href="/pair" />
  if (removed)
    return (
      <View style={styles.screen}>
        <Empty title={t("mobile.removed.title")} body={t("mobile.removed.body", { team })}>
          <Button label={t("mobile.removed.again")} onPress={() => forget().then(() => router.replace("/pair"))} />
        </Empty>
      </View>
    )

  const rows = orderRecent(chats ?? [], statuses)
  const choices = newChatChoices(chats ?? [], agents)
  const chosen = picked && choices.some((a) => a.id === picked.id) ? picked : choices[0]

  const start = (text: string) => {
    if (!chosen || starting) return
    setStarting(true)
    createChat(device, chosen).then(
      (chat) => {
        setStarting(false)
        router.push({ pathname: "/chat/[id]", params: { id: chat.id, first: text } })
      },
      (e: unknown) => {
        setStarting(false)
        report(e)
        setFailed(true)
      }
    )
  }

  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.recent.title")} place="recent" count={chats?.length} menuRef={menuRef} />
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
            <Button label={t("mobile.recent.retry")} onPress={load} variant="secondary" />
          </Empty>
        ) : rows.length === 0 ? (
          <Empty title={t("mobile.recent.emptyTitle")} body={t("mobile.recent.emptyBody")} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(c) => c.id}
            renderItem={({ item }) => <Row chat={item} status={statuses[item.id]} agents={agents} />}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        )}
        <Composer ref={composerRef} placeholder={t("mobile.chat.placeholderNew")} who={chosen} agents={agents} onWho={() => setPicking(true)} onSend={start} disabled={!chosen || starting} />
      </KeyboardAvoidingView>
      <WhoAnswers open={picking} onClose={() => setPicking(false)} choices={choices} agents={agents} recommended={choices[0]} chosen={chosen} onChoose={setPicked} />
      {tour.next && <Tip id={tour.next} target={tour.next === "menu" ? menuRef : composerRef} onDone={() => tour.next && tour.done(tour.next)} />}
    </View>
  )
}

function Row({ chat, status, agents }: { chat: Chat; status: ChatStatus | undefined; agents: ReadonlyArray<Agent> }) {
  const agent = rowAgent(chat, status, agents)
  const state = rowState(status)
  const preview = previewOf(chat, agents)
  const title = chat.title || t("mobile.recent.untitled")
  const time = chat.lastAt ? formatAge(chat.lastAt) : ""
  const line = state === "waiting" ? t("mobile.state.waiting") : state === "running" ? status?.label || t("mobile.state.running") : state === "failed" ? t("mobile.state.failed") : undefined
  const ink = state === "waiting" ? "warning" : state === "running" ? "accentText" : "danger"
  const previewText = preview ? (preview.by ? t("mobile.recent.by", { name: preview.by, text: preview.text }) : preview.text) : ""
  const label = [title, agent?.name, line, time, status?.unread ? t("mobile.recent.unread") : undefined].filter(Boolean).join(", ")
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={previewText || undefined}
      onPress={() => router.push({ pathname: "/chat/[id]", params: { id: chat.id } })}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <Face tone={agent ? toneOf(agent, agents) : 0} size={face.xl} state={state === "running" ? "working" : state === "waiting" ? "waiting" : "idle"} />
      <View style={[ui.grow, styles.rowBody]}>
        <View style={styles.rowTop}>
          <T kind="lead" strong="semibold" numberOfLines={1} style={ui.grow}>
            {title}
          </T>
          <T kind="small" tone="muted">
            {time}
          </T>
        </View>
        {line && (
          <View style={styles.rowTop}>
            <Dot size={6} color={color[ink]} />
            <T kind="small" tone={ink} numberOfLines={1} style={ui.grow}>
              {line}
            </T>
          </View>
        )}
        {previewText ? (
          <View style={styles.rowTop}>
            <T kind="body" tone="muted" numberOfLines={1} style={ui.grow}>
              {previewText}
            </T>
            {status?.unread && <Dot size={10} color={color.accent} />}
          </View>
        ) : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingVertical: space.s },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, paddingHorizontal: margin.list, paddingVertical: space.m },
  rowBody: { gap: space.xs / 2 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: space.s }
})

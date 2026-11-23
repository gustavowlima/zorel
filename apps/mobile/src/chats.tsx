// The conversations the person sees, read once for every place that shows them (Home, Recentes, Pendências' titles):
// again when the link comes back, when someone changed the list, and when a screen asks (pull, focus). Offline with the
// list already here, it keeps it and tries again. Also the pieces those places share: a row, the gate in front of a
// place (keychain still loading, not connected, removed) and the box that starts a conversation.
import type { Agent, Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { Redirect, router } from "expo-router"
import { createContext, forwardRef, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Composer } from "./composer.tsx"
import { Face, type FaceState, toneOf } from "./face.tsx"
import { Dot } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { createChat, listChats } from "./server.ts"
import { color, face, margin, space } from "./theme.ts"
import { Button, Empty, T, styles as ui, type ViewRef } from "./ui.tsx"
import { newChatChoices, previewOf, type RowState, rowAgent, rowState } from "./view.ts"
import { WhoAnswers } from "./who.tsx"

const RETRY_MS = 5000

// Where a conversation was opened from: its back button says so ("Back to Home").
export type From = "home" | "recent" | "pending" | "agents"
export const placeName = (from: string | undefined) =>
  from === "home"
    ? t("mobile.home.title")
    : from === "pending"
      ? t("mobile.pending.title")
      : from === "agents"
        ? t("mobile.agents.title")
        : t("mobile.recent.title")
export const openChat = (id: string, from: From, first?: string) =>
  router.push({ pathname: "/chat/[id]", params: first === undefined ? { id, from } : { id, from, first } })

type ChatsValue = { readonly chats: ReadonlyArray<Chat> | undefined; readonly failed: boolean; readonly reload: () => void }
const Ctx = createContext<ChatsValue | null>(null)

export function useChats(): ChatsValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("useChats outside ChatsProvider")
  return v
}

export function ChatsProvider({ children }: { children: ReactNode }) {
  const { device, live, chatsChanged, report } = useLink()
  const [chats, setChats] = useState<ReadonlyArray<Chat> | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const reload = useCallback(() => {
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
  useEffect(reload, [reload, chatsChanged, live])
  useEffect(() => {
    if (!failed || chats === undefined) return
    const timer = setTimeout(reload, RETRY_MS)
    return () => clearTimeout(timer)
  }, [failed, chats, reload])
  const value = useMemo(() => ({ chats, failed, reload }), [chats, failed, reload])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// In front of a place: nothing while the keychain reads, Connect when there's no phone yet, "This phone was
// disconnected" when the team removed it.
export function PlaceGate({ children }: { children: ReactNode }) {
  const { device, removed, forget, team } = useLink()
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
  return children
}

// A row's face by its state (a lookup, as the desktop's chat rows show it).
const FACE_OF: Record<RowState | "idle", FaceState> = { running: "working", waiting: "waiting", failed: "failed", idle: "idle" }

// A conversation's row (design spec §5.4): face (ring when working, amber dot when waiting, red dot when failed), title, time, a state line
// when there's news, the preview with who wrote it, a blue dot when unread.
export function ChatRow({ chat, status, agents, from }: { chat: Chat; status: ChatStatus | undefined; agents: ReadonlyArray<Agent>; from: From }) {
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
      onPress={() => openChat(chat.id, from)}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <Face tone={agent ? toneOf(agent, agents) : 0} size={face.xl} state={FACE_OF[state ?? "idle"]} />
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

// The box at the bottom of Home and Recentes: a new conversation with the agent used last, or the one chosen in "Who
// answers?". `fill` puts text in it (an idea from "Start here").
export const NewChatBox = forwardRef<ViewRef, { from: From; fill?: { readonly text: string } | undefined }>(function NewChatBox({ from, fill }, ref) {
  const { device, agents, report } = useLink()
  const { chats } = useChats()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)
  const choices = newChatChoices(chats ?? [], agents)
  const chosen = picked && choices.some((a) => a.id === picked.id) ? picked : choices[0]
  const start = (first: string) => {
    if (!chosen || starting || !device) return
    setStarting(true)
    setFailed(false)
    createChat(device, chosen).then(
      (chat) => {
        setStarting(false)
        openChat(chat.id, from, first)
      },
      (e: unknown) => {
        setStarting(false)
        setFailed(true)
        report(e)
      }
    )
  }
  return (
    <>
      {failed && (
        <T kind="small" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
          {t("mobile.home.startFailed")}
        </T>
      )}
      <Composer ref={ref} placeholder={t("mobile.chat.placeholderNew")} who={chosen} agents={agents} onWho={() => setPicking(true)} onSend={start} disabled={!chosen || starting} fill={fill} />
      <WhoAnswers open={picking} onClose={() => setPicking(false)} choices={choices} agents={agents} recommended={choices[0]} chosen={chosen} onChoose={setPicked} />
    </>
  )
})

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, paddingHorizontal: margin.list, paddingVertical: space.m },
  rowBody: { gap: space.xs / 2 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: space.s },
  error: { paddingHorizontal: margin.list, paddingBottom: space.xs }
})

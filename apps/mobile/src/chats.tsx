// The conversations the person sees, read once for every place that shows them (Home, Recentes, Pendências' titles):
// again when the link comes back, when someone changed the list, and when a screen asks (pull, focus). Offline with the
// list already here, it keeps it and tries again. Also the pieces those places share: a row, the gate in front of a
// place (keychain still loading, not connected, removed) and the box that starts a conversation.
import type { Agent, Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { Redirect, router } from "expo-router"
import { createContext, forwardRef, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { StyleSheet, View } from "react-native"
import { Composer } from "./composer.tsx"
import { Face, type FaceState, toneOf } from "./face.tsx"
import { Dot } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { createChat, listChats } from "./server.ts"
import { color, face, margin, space } from "./theme.ts"
import { rowTime } from "./rows.ts"
import { Button } from "./ui-buttons.tsx"
import { Empty } from "./ui-feedback.tsx"
import { Row } from "./ui-lists.tsx"
import { T, type Tone, type ViewRef } from "./ui-text.tsx"
import { newChatChoices, previewOf, type RowState, rowAgent, rowState } from "./view.ts"
import { WhoAnswers } from "./who.tsx"

const RETRY_MS = 5000

// Where a conversation was opened from: its back button says so ("Back to Home").
export type From = "home" | "recent" | "pending" | "agents" | "tasks" | "projects"
const PLACE: Record<From, () => string> = {
  home: () => t("mobile.home.title"),
  recent: () => t("mobile.recent.title"),
  pending: () => t("mobile.pending.title"),
  agents: () => t("mobile.agents.title"),
  tasks: () => t("mobile.tasks.title"),
  projects: () => t("mobile.projects.title")
}
export const placeName = (from: string | undefined) => (PLACE[from as From] ?? PLACE.recent)()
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
        <Empty title={t("mobile.removed.title")} body={t("mobile.removed.body", { team: team.name })}>
          <Button label={t("mobile.removed.again")} onPress={() => forget().then(() => router.replace("/pair"))} />
        </Empty>
      </View>
    )
  return children
}

// A conversation's row (frames 02, 05): face (ring when working, amber dot when waiting), title, a sub line (what's
// happening when there's news, else the preview with who wrote it), and at the right the time over a state dot
// (amber waiting, blue working or unread).
type Look = { readonly line: () => string; readonly ink: Tone; readonly face: FaceState; readonly dot?: string }
const LOOK: Record<RowState, (status: ChatStatus | undefined) => Look> = {
  waiting: () => ({ line: () => t("mobile.state.waiting"), ink: "warning", face: "waiting", dot: color.warning }),
  running: (s) => ({ line: () => s?.label || t("mobile.state.running"), ink: "muted", face: "working", dot: color.accent }),
  failed: () => ({ line: () => t("mobile.state.failed"), ink: "danger", face: "idle" })
}

export function ChatRow({ chat, status, agents, from }: { chat: Chat; status: ChatStatus | undefined; agents: ReadonlyArray<Agent>; from: From }) {
  const agent = rowAgent(chat, status, agents)
  const state = rowState(status)
  const look = state ? LOOK[state](status) : undefined
  const preview = previewOf(chat, agents)
  const title = chat.title || t("mobile.recent.untitled")
  const time = rowTime(chat.lastAt ?? undefined)
  const previewText = preview ? (preview.by ? t("mobile.recent.by", { name: preview.by, text: preview.text }) : preview.text) : ""
  // A channel with no messages yet says so, so its line is not just the title.
  const idle = !look && !preview
  const sub = look?.line() || previewText || (idle ? t("mobile.recent.empty") : "")
  const dot = look?.dot ?? (status?.unread ? color.accent : undefined)
  const label = [title, agent?.name, look?.line(), time, status?.unread ? t("mobile.recent.unread") : undefined].filter(Boolean).join(", ")
  return (
    <Row
      title={title}
      sub={sub}
      subTone={look?.ink ?? (idle ? "dim" : "muted")}
      label={label}
      hint={look ? previewText || undefined : undefined}
      onPress={() => openChat(chat.id, from)}
      lead={<Face tone={agent ? toneOf(agent, agents) : 0} size={face.m} state={look?.face ?? "idle"} />}
      trailing={
        time || dot ? (
          <View style={styles.end}>
            <T kind="small" tone="dim">
              {time}
            </T>
            {dot ? <Dot size={8} color={dot} /> : null}
          </View>
        ) : null
      }
    />
  )
}

// The box's hint per place (frames 02, 05).
const PLACEHOLDER: Record<From, () => string> = {
  projects: () => t("mobile.chat.placeholderNew"),
  home: () => t("mobile.home.placeholder"),
  recent: () => t("mobile.recent.placeholder"),
  pending: () => t("mobile.chat.placeholderNew"),
  agents: () => t("mobile.chat.placeholderNew"),
  tasks: () => t("mobile.chat.placeholderNew")
}

// The box at the bottom of Home and Recentes: a new conversation with the agent used last, or the one chosen in "Who
// answers?". `fill` puts text in it (an idea from "Start here").
// A chat at work now (frame 02): face with its ring, the chat, who and since when; the server's label is read after.
export function WorkingRow({ chat, status, from = "home" }: { chat: Chat; status: ChatStatus | undefined; from?: From }) {
  const { agents } = useLink()
  const agent = agents.find((a) => a.id === (status?.agentId ?? chat.agentIds[0]))
  const title = chat.title || t("mobile.recent.untitled")
  const sub = [agent?.name, status?.updatedAt ? formatAge(status.updatedAt) : undefined].filter(Boolean).join(" · ")
  return (
    <Row
      title={title}
      sub={sub}
      hint={status?.label || t("mobile.state.running")}
      onPress={() => openChat(chat.id, from)}
      lead={<Face tone={agent ? toneOf(agent, agents) : 0} size={face.m} state="working" />}
    />
  )
}

// A project's agents come first: the box suggests the first of them; the rest of the choices follow.
const projectFirst = (choices: ReadonlyArray<Agent>, agents: ReadonlyArray<Agent>, ids: ReadonlyArray<string>): Agent[] => [
  ...ids.flatMap((id) => agents.filter((a) => a.id === id)),
  ...choices.filter((c) => !ids.includes(c.id))
]

export const NewChatBox = forwardRef<ViewRef, { from: From; fill?: { readonly text: string } | undefined; projectId?: string | undefined; projectAgentIds?: ReadonlyArray<string>; placeholder?: string | undefined }>(function NewChatBox({ from, fill, projectId, projectAgentIds = [], placeholder }, ref) {
  const { device, agents, report } = useLink()
  const { chats } = useChats()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)
  const choices = projectFirst(newChatChoices(chats ?? [], agents), agents, projectAgentIds)
  const chosen = picked && choices.some((a) => a.id === picked.id) ? picked : choices[0]
  const start = (first: string) => {
    if (!chosen || starting || !device) return
    setStarting(true)
    setFailed(false)
    createChat(device, { agent: chosen, projectId: projectId ?? null }).then(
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
      <Composer ref={ref} placeholder={placeholder ?? PLACEHOLDER[from]()} who={chosen} agents={agents} onWho={() => setPicking(true)} onSend={start} disabled={!chosen || starting} fill={fill} />
      <WhoAnswers open={picking} onClose={() => setPicking(false)} choices={choices} agents={agents} recommended={choices[0]} chosen={chosen} onChoose={setPicked} />
    </>
  )
})

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  end: { alignSelf: "stretch", alignItems: "flex-end", justifyContent: "center", gap: space.xs },
  error: { paddingHorizontal: margin.list, paddingBottom: space.xs }
})

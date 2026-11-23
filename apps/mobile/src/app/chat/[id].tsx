// A conversation, live (design spec §5.5; plan M2): the history, then `subscribeChat` folded with the same reducer as
// the web (@zorel/contracts/chat-state). Replies come in with a blue cursor and their work folded into one line; the
// box says "Message {name}", "Who answers?" picks someone else, and while someone works the button stops their reply
// (`interrupt`). Coming back to the front reconnects (link.tsx) and the snapshot replaces the state; a message the
// team didn't get stays faded with "Not sent · Try again" (same clientId, so a retry never sends it twice).
import { type Agent, type Chat, MAX_ATTACHMENTS, type Memory, type Message } from "@zorel/contracts"
import { type ChatState, emptyChat, type LiveTurn, reduceChat } from "@zorel/contracts/chat-state"
import type { Approval } from "@zorel/contracts/events"
import { formatTime, type MessageKey, t } from "@zorel/i18n"
import { Base64Url } from "effect/encoding"
import { getRandomBytes } from "expo-crypto"
import * as DocumentPicker from "expo-document-picker"
import * as ImagePicker from "expo-image-picker"
import { useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AccessibilityInfo, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ChatMenu, ChatMoreButton } from "../../chat-menu.tsx"
import { openChat, placeName } from "../../chats.tsx"
import { type Attaching, Composer } from "../../composer.tsx"
import { MemoryCard, RequestCard } from "../../decide.tsx"
import { Markdown } from "../../markdown.tsx"
import { type MoreAction, MoreSheet, SkillsSheet } from "../../more.tsx"
import { KeptCard, NoteLineView } from "../../notes.tsx"
import { usePending } from "../../pending.tsx"
import { Face, toneOf } from "../../face.tsx"
import { useLink } from "../../link.tsx"
import { BackButton } from "../../nav.tsx"
import { consolidateChat, createChat, listChats, listMemories, listMessages, listProjects, type Picked, TooBig, uploadAttachment } from "../../server.ts"
import { liveRows, savedRows, StepsPill } from "../../steps.tsx"
import { color, face, margin, radius, size, space } from "../../theme.ts"
import { Empty, Notice, SkeletonRows, T, styles as ui } from "../../ui.tsx"
import { addressed, endingOf, liveLine, membersOf, mergeMessages, type NoteLine, noteLine, type Outgoing, questionOptions, savedLine, skillsFor, skillToken, unechoed } from "../../view.ts"
import { WhoAnswers } from "../../who.tsx"

const SEND_TIMEOUT_MS = 15_000
const CURSOR = "▍" // the live reply's blue cursor (still: nothing blinks)

type Item =
  | { key: string; kind: "message"; message: Message }
  | { key: string; kind: "outgoing"; out: Outgoing }
  | { key: string; kind: "approval"; approval: Approval }
  | { key: string; kind: "live"; live: LiveTurn }
  | { key: string; kind: "note"; line: NoteLine }
  | { key: string; kind: "kept"; memory: { id: string; scope: string; text: string } }
  | { key: string; kind: "proposed"; memory: Memory }

export default function Conversation() {
  const { id, first, from, fill } = useLocalSearchParams<{ id: string; first?: string; from?: string; fill?: string }>()
  const insets = useSafeAreaInsets()
  const { device, live, agents, state: link, report, chatsChanged } = useLink()
  const pending = usePending()
  const [chat, setChat] = useState<Chat | undefined>(undefined)
  const [history, setHistory] = useState<ReadonlyArray<Message>>([])
  const [fold, setFold] = useState<ChatState>(emptyChat)
  const [gone, setGone] = useState(false)
  const [outbox, setOutbox] = useState<ReadonlyArray<Outgoing>>([])
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const [files, setFiles] = useState<ReadonlyArray<Attaching & { id?: string }>>([])
  const [append, setAppend] = useState<{ readonly text: string } | undefined>(undefined)
  const [moreOpen, setMoreOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [skills, setSkills] = useState<ReadonlyArray<Memory>>([])
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hasFolder, setHasFolder] = useState(false)
  const firstSent = useRef(false)

  // The chat's title and agents, and its history (the snapshot carries only what's after the summary).
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when someone changed the list
  useEffect(() => {
    if (!device || !id) return
    listChats(device).then((all) => {
      const found = all.find((c) => c.id === id)
      if (found) setChat(found)
      else setGone(true)
    }, report)
    listMessages(device, id).then(setHistory, report)
  }, [device, id, report, chatsChanged])

  // Work (the •••) only when the chat's project has a folder.
  useEffect(() => {
    if (!device || !chat?.projectId) return setHasFolder(false)
    listProjects(device).then((all) => setHasFolder(!!all.find((p) => p.id === chat.projectId)?.path), () => setHasFolder(false))
  }, [device, chat?.projectId])

  // Opened from Work ("Ask {agent} …"): the box starts with it, not sent.
  useEffect(() => {
    if (fill) setAppend({ text: fill })
  }, [fill])

  // Live: snapshot first, then events. A new link (back in front, a renewed session) subscribes again.
  useEffect(() => {
    if (!live || !id) return
    return live.chat(
      id,
      (e) => setFold((s) => reduceChat(s, e)),
      () => setGone(true)
    )
  }, [live, id])

  // Say when a reply finished (the screen reader, politely): the replies that just stopped being live.
  const lives = useRef<ReadonlyArray<LiveTurn>>([])
  useEffect(() => {
    for (const l of lives.current) if (!fold.lives.some((x) => x.turnId === l.turnId)) AccessibilityInfo.announceForAccessibility(t("mobile.chat.finished", { name: nameOf(l.agentId, agents) }))
    lives.current = fold.lives
  }, [fold.lives, agents])

  const messages = useMemo(() => mergeMessages(history, fold.messages), [history, fold.messages])
  const members = chat ? membersOf(chat, agents) : []
  const lead = members[0]
  const chosen = picked && members.some((a) => a.id === picked.id) ? picked : lead
  const working = fold.lives.length > 0 || fold.pending > 0
  const newest = fold.lives[fold.lives.length - 1]
  const busyName = nameOf(newest?.agentId ?? chosen?.id ?? null, agents)

  const send = useCallback(
    (out: Outgoing) => {
      setOutbox((all) => [...all.filter((o) => o.clientId !== out.clientId), { ...out, state: "sending" }])
      const mark = (state: Outgoing["state"]) => setOutbox((all) => all.map((o) => (o.clientId === out.clientId ? { ...o, state } : o)))
      if (!live || !id) return mark("failed")
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), SEND_TIMEOUT_MS))
      const payload = out.attachmentIds?.length ? { chatId: id, clientId: out.clientId, text: out.text, attachmentIds: out.attachmentIds } : { chatId: id, clientId: out.clientId, text: out.text }
      Promise.race([live.send(payload), timeout]).then(
        () => mark("sent"),
        () => mark("failed")
      )
    },
    [live, id]
  )
  const compose = useCallback(
    (text: string) => {
      // The files that finished uploading go with it; files alone still say something.
      const ready = files.filter((f) => f.state === "ready" && f.id)
      const body = text || (ready.length ? t("composer.seeAttachments") : "")
      if (!body) return
      send({
        clientId: Base64Url.encode(getRandomBytes(12)),
        text: addressed(body, chosen, lead),
        at: Date.now(),
        state: "sending",
        seen: messages.filter((m) => m.role === "user").map((m) => m.id),
        attachmentIds: ready.map((f) => f.id as string),
        files: ready.map((f) => f.name)
      })
      setFiles([])
    },
    [send, chosen, lead, messages, files]
  )

  // + › a photo or a file: each one uploads as soon as it's picked ("Attaching…"), so sending waits on nothing.
  const attach = useCallback(
    (picked: ReadonlyArray<Picked>) => {
      if (!device || !id) return
      const room = Math.max(0, MAX_ATTACHMENTS - files.length)
      for (const file of picked.slice(0, room)) {
        const key = Base64Url.encode(getRandomBytes(9))
        setFiles((all) => [...all, { key, name: file.name, state: "uploading" }])
        uploadAttachment(device, id, file).then(
          (a) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, state: "ready", id: a.id } : f))),
          (e: unknown) => {
            report(e)
            const error = e instanceof TooBig ? t("mobile.box.tooBig", { name: file.name }) : t("mobile.box.uploadFailed", { name: file.name })
            setFiles((all) => all.map((f) => (f.key === key ? { ...f, state: "failed", error } : f)))
          }
        )
      }
    },
    [device, id, files.length, report]
  )
  const pickPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.85 })
    if (result.canceled) return
    attach(result.assets.map((a) => ({ uri: a.uri, name: a.fileName ?? t("mobile.box.photoName"), mime: a.mimeType ?? "image/jpeg", size: a.fileSize })))
  }
  const pickFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
    if (result.canceled) return
    attach(result.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType ?? "application/octet-stream", size: a.size })))
  }
  const onMore = (action: MoreAction) => {
    if (action === "photo") void pickPhoto()
    else if (action === "file") void pickFile()
    else if (action === "call") setAppend({ text: "@" })
    else if (action === "skill") setSkillsOpen(true)
    else if (action === "summarize" && device && id) consolidateChat(device, id).then(() => setNotice(t("mobile.box.summarized")), report)
    else if (action === "newChat" && device && lead && chat?.projectId)
      createChat(device, lead, chat.projectId).then((c) => openChat(c.id, "recent"), report)
  }
  const openMore = () => {
    setMoreOpen(true)
    if (device) listMemories(device).then((all) => setSkills(chat ? skillsFor(all, chat) : []), () => setSkills([]))
  }

  // Opened from Recentes' box with the first message: send it once the chat is live.
  useEffect(() => {
    if (!first || firstSent.current || !live || !fold.ready || !chat) return
    firstSent.current = true
    compose(first)
  }, [first, live, fold.ready, chat, compose])

  const stop = () => {
    if (!live || !id) return
    live.interrupt(id, newest?.turnId).catch(() => {})
  }

  // Memories an agent wants to keep from this chat wait at its end, as in Pendências.
  const proposed = useMemo(() => pending.memories.filter((m) => m.chatId === id), [pending.memories, id])
  const items = useMemo<Item[]>(() => {
    // Messages and this session's notes (handoffs, model switches, kept memories) in the order they happened.
    const timeline: Array<{ at: number; item: Item }> = messages.map((m) => ({ at: m.at, item: { key: m.id, kind: "message", message: m } }))
    fold.notes.forEach((n, i) => {
      const line = noteLine(n, agents)
      if (line) timeline.push({ at: n.at, item: { key: `note-${i}`, kind: "note", line } })
      if (n.kind === "remembered") for (const m of n.memories) timeline.push({ at: n.at, item: { key: `kept-${m.id}`, kind: "kept", memory: m } })
    })
    const out = timeline.sort((a, b) => a.at - b.at).map((x) => x.item)
    for (const o of unechoed(outbox, messages)) out.push({ key: o.clientId, kind: "outgoing", out: o })
    for (const a of fold.approvals) out.push({ key: a.id, kind: "approval", approval: a })
    for (const m of proposed) out.push({ key: `proposed-${m.id}`, kind: "proposed", memory: m })
    for (const l of fold.lives) out.push({ key: l.turnId, kind: "live", live: l })
    return out.reverse() // the list is inverted: newest at the bottom, by the box
  }, [messages, fold.notes, agents, outbox, fold.approvals, proposed, fold.lives])

  const title = chat?.title || t("mobile.recent.untitled")
  const people = members.map((a) => a.name).join(", ")
  const reconnecting = fold.ready && link !== "live"

  return (
    <View style={styles.screen}>
      <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
        <BackButton place={placeName(from)} />
        {lead && <Face tone={toneOf(lead, agents)} size={face.l} state={working ? "working" : "idle"} glow />}
        <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={[title, people].filter(Boolean).join(", ")}>
          <T kind="lead" strong="semibold" numberOfLines={1}>
            {title}
          </T>
          {people ? (
            <T kind="small" tone="muted" numberOfLines={1}>
              {people}
            </T>
          ) : null}
        </View>
        {!gone && id ? <ChatMoreButton onPress={() => setMenuOpen(true)} /> : null}
      </View>
      {reconnecting && <Notice tone="info" text={t("mobile.chat.reconnecting")} />}
      {notice && <Notice tone="info" text={notice} action={{ label: t("mobile.menu.close"), onPress: () => setNotice(undefined) }} />}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {gone ? (
          <Empty title={t("mobile.chat.failed")} />
        ) : !fold.ready && !history.length ? (
          <SkeletonRows count={3} label={t("mobile.recent.loading")} />
        ) : items.length === 0 ? (
          <Empty title={t("mobile.chat.empty")} />
        ) : (
          <FlatList
            inverted
            data={items}
            keyExtractor={(i) => i.key}
            renderItem={({ item }) => <Entry item={item} agents={agents} lead={lead?.id} onRetry={send} />}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        )}
        {!gone && (
          <Composer
            placeholder={t("mobile.chat.placeholder", { name: chosen?.name ?? t("common.assistant") })}
            who={chosen}
            agents={agents}
            onWho={() => setPicking(true)}
            onSend={compose}
            working={working ? { name: busyName, onStop: stop } : undefined}
            disabled={!chat}
            append={append}
            onMore={openMore}
            files={files}
            onRemoveFile={(key) => setFiles((all) => all.filter((f) => f.key !== key))}
            members={members}
          />
        )}
      </KeyboardAvoidingView>
      <WhoAnswers open={picking} onClose={() => setPicking(false)} choices={members} agents={agents} recommended={lead} chosen={chosen} onChoose={setPicked} />
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} onPick={onMore} hasSkills={skills.length > 0} inProject={!!chat?.projectId} canAttach={files.length < MAX_ATTACHMENTS} />
      {id ? <ChatMenu open={menuOpen} onClose={() => setMenuOpen(false)} chatId={id} hasFolder={hasFolder} /> : null}
      <SkillsSheet open={skillsOpen} onClose={() => setSkillsOpen(false)} skills={skills} onPick={(m) => setAppend({ text: `${skillToken(m)} ` })} />
    </View>
  )
}

const nameOf = (agentId: string | null, agents: ReadonlyArray<Agent>) => agents.find((a) => a.id === agentId)?.name ?? t("common.assistant")

function Entry({ item, agents, lead, onRetry }: { item: Item; agents: ReadonlyArray<Agent>; lead: string | undefined; onRetry: (o: Outgoing) => void }) {
  switch (item.kind) {
    case "message":
      return item.message.role === "user" ? <Bubble text={item.message.text} files={item.message.attachments.map((a) => a.name)} /> : <Reply message={item.message} agents={agents} />
    case "outgoing":
      return <Bubble text={item.out.text} files={item.out.files} failed={item.out.state === "failed"} onRetry={() => onRetry(item.out)} />
    case "approval":
      return <Request approval={item.approval} />
    case "note":
      return <NoteLineView line={item.line} />
    case "kept":
      return <KeptCard memory={item.memory} fallbackAgent={lead} />
    case "proposed":
      return <MemoryCard memory={item.memory} />
    case "live":
      return <LiveReply live={item.live} agents={agents} />
  }
}

// The person's message: a raised bubble on the right (never blue), its bottom right corner tighter.
function Bubble({ text, files, failed = false, onRetry }: { text: string; files?: ReadonlyArray<string> | undefined; failed?: boolean; onRetry?: () => void }) {
  return (
    <View style={styles.mine}>
      <View style={[styles.bubble, failed && { opacity: 0.6 }]}>
        <T kind="lead" selectable>
          {text}
        </T>
      </View>
      {files && files.length > 0 && (
        <View style={styles.files}>
          {files.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a message's files may repeat a name
            <View key={i} style={styles.option} accessible accessibilityLabel={t("mobile.box.fileNamed", { name })}>
              <T kind="small" tone="secondary" numberOfLines={1}>
                {name}
              </T>
            </View>
          ))}
        </View>
      )}
      {failed && onRetry && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${t("mobile.chat.notSent")}. ${t("mobile.chat.tryAgain")}`} onPress={onRetry} hitSlop={space.m} style={styles.retry}>
          <T kind="small" tone="danger">
            {t("mobile.chat.notSent")}
          </T>
          <T kind="small" strong="semibold" tone="accentText">
            {t("mobile.chat.tryAgain")}
          </T>
        </Pressable>
      )}
    </View>
  )
}

// The agent's head line: face 26, "**{name}** {role} · {time}".
function Author({ agentId, agents, at, working = false }: { agentId: string | null; agents: ReadonlyArray<Agent>; at?: number; working?: boolean }) {
  const agent = agents.find((a) => a.id === agentId)
  return (
    <View style={styles.author}>
      <Face tone={agent ? toneOf(agent, agents) : 0} size={face.m} state={working ? "working" : "idle"} />
      <T kind="small" tone="muted" numberOfLines={1} style={ui.grow}>
        <T kind="small" strong="semibold">
          {agent?.name ?? t("common.assistant")}
        </T>
        {[agent?.title ? ` ${agent.title}` : "", at ? ` · ${formatTime(at)}` : ""].join("")}
      </T>
    </View>
  )
}

const ENDING: Record<NonNullable<ReturnType<typeof endingOf>>, MessageKey> = { interrupted: "chat.interrupted", cancelled: "chat.cancelled", failed: "chat.failed" }

function Reply({ message: m, agents }: { message: Message; agents: ReadonlyArray<Agent> }) {
  const line = savedLine(m)
  const ending = endingOf(m)
  return (
    <View style={styles.reply}>
      <Author agentId={m.agentId} agents={agents} at={m.at} />
      <View style={styles.replyBody}>
        {line && <StepsPill line={line} rows={savedRows(m)} />}
        {m.text ? <Markdown text={m.text} /> : null}
        {ending && (
          <T kind="small" tone={ending === "failed" ? "danger" : "muted"}>
            {t(ENDING[ending])}
          </T>
        )}
      </View>
    </View>
  )
}

// A reply being written: the author's ring, the work so far and the text with a blue cursor.
function LiveReply({ live, agents }: { live: LiveTurn; agents: ReadonlyArray<Agent> }) {
  const line = liveLine(live.steps)
  return (
    <View style={styles.reply}>
      <Author agentId={live.agentId} agents={agents} working />
      <View style={styles.replyBody}>
        {line && <StepsPill line={line} rows={liveRows(live.steps)} />}
        {live.text ? <Markdown text={live.text} live /> : null}
        <T kind="lead" tone="accentText" accessible={false}>
          {CURSOR}
        </T>
      </View>
    </View>
  )
}

// A request waiting on the person, inside the conversation: the same card as Pendências without a face (the reply
// above has it), Decline · Approve opening the decision sheet. A question shows what was asked; answering from the
// phone needs the server's signed answer (spec 021 M3, Back-end), so it says to answer on the computer meanwhile.
function Request({ approval: a }: { approval: Approval }) {
  if (a.kind !== "question") return <RequestCard approval={a} withFace={false} />
  const options = questionOptions(a)
  return (
    <View style={styles.request} accessible accessibilityLabel={`${t("mobile.chat.waitingYou")}. ${a.preview ?? a.summary}`}>
      <T kind="label" strong="semibold" tone="warning">
        {t("mobile.chat.waitingYou")}
      </T>
      <T kind="lead" strong="semibold" selectable>
        {a.preview ?? a.summary}
      </T>
      {options.length > 0 && (
        <View style={styles.options}>
          {options.map((o) => (
            <View key={o} style={styles.option}>
              <T kind="body" tone="secondary">
                {o}
              </T>
            </View>
          ))}
        </View>
      )}
      <T kind="small" tone="muted">
        {t("mobile.pending.answerOnComputer")}
      </T>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.top, paddingHorizontal: margin.card, paddingBottom: space.s },
  list: { paddingHorizontal: margin.card, paddingVertical: space.l, gap: space.l },
  mine: { alignItems: "flex-end", gap: space.xs },
  bubble: { maxWidth: "85%", paddingHorizontal: space.l, paddingVertical: space.m - 2, backgroundColor: color.raised, borderRadius: radius.bubble, borderBottomRightRadius: radius.bubbleTail },
  retry: { flexDirection: "row", gap: space.s, minHeight: size.touch - space.l, alignItems: "center" },
  reply: { gap: space.s },
  author: { flexDirection: "row", alignItems: "center", gap: space.s },
  replyBody: { gap: space.s, paddingLeft: face.m + space.s },
  request: { gap: space.s, padding: margin.card, borderRadius: radius.card, borderWidth: 1.5, borderColor: color.warning, backgroundColor: color.surface },
  well: { padding: space.m, borderRadius: radius.control, backgroundColor: color.raised },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  files: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.s, maxWidth: "85%" },
  option: { paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.round, backgroundColor: color.raised }
})

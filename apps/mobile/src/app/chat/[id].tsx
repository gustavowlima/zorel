// A conversation, live (frame 06; design spec §5.5; plan M2): the history, then `subscribeChat` folded with the same reducer as
// the web (@zorel/contracts/chat-state). Replies come in with a blue cursor and their work folded into one line; the
// box says "Message {name}", "Who answers?" picks someone else, and while someone works the button stops their reply
// (`interrupt`). What waits on the person is a card in the reply that asked, where its answer stays (asks.tsx);
// "Waiting for you" over the list goes back to it when it's scrolled away. The top is icons only (D14): back, the Zorel mark (the
// menu page) and the channel's options (an amber dot when something here waits on you). Coming back to the front
// reconnects (link.tsx) and the snapshot replaces the state; a message the
// team didn't get stays faded with "Not sent · Try again" (same clientId, so a retry never sends it twice).
import { type Agent, type Chat, isPassReply, MAX_ATTACHMENTS, type Memory, type Message } from "@zorel/contracts"
import { excerpt, type Quote, withQuote } from "@zorel/contracts/chat-text"
import { type ChatState, emptyChat, type LiveTurn, reduceChat } from "@zorel/contracts/chat-state"
import { t } from "@zorel/i18n"
import { Base64Url } from "effect/encoding"
import { getRandomBytes } from "expo-crypto"
import * as DocumentPicker from "expo-document-picker"
import * as ImagePicker from "expo-image-picker"
import { router, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AccessibilityInfo, FlatList, KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native"
import { ChannelOptionsButton } from "../../chat-menu"
import { ChatBottom } from "../../chat-bottom"
import { Bubble, LiveReply, Reply } from "../../chat-message"
import { openChat, placeName } from "../../chats"
import { type Attaching, Composer } from "../../composer"
import { AskCard } from "../../asks"
import { MemoryCard } from "../../decide"
import { ModelPicker } from "../../model-picker"
import { type MoreAction, MoreSheet, SkillsSheet } from "../../more"
import { KeptCard, NoteLineView } from "../../notes"
import { deliver, outboxOf, setOutbox, watchOutbox } from "../../outbox"
import { usePending, useWhoDecides } from "../../pending"
import { useLink } from "../../link"
import { BackTop, MarkButton } from "../../nav"
import type { Device } from "../../pairing"
import { consolidateChat, createChat, listChats, listMemories, listMessages, type Picked, setChatModel, TooBig, uploadAttachment } from "../../server"
import { color, margin, radius, space } from "../../theme"
import { Empty, Notice, SkeletonRows } from "../../ui-feedback"
import { styles as ui } from "../../ui-styles"
import { Button } from "../../ui-buttons"
import { T } from "../../ui-text"
import { addressed, agentName, type Ask, asksOf, failedFiles, looseAsks, membersOf, mergeMessages, nobodyAnswers, type NoteLine, noteItem, type Outgoing, personName, rounds, skillsFor, skillToken, type Stop, unechoed } from "../../view"
import { type ReplyActions, ReplyCtx } from "../../reply-parts"
import { ContinueCard, PassLine } from "../../trace"
import { WhoAnswers } from "../../who"

const SEND_TIMEOUT_MS = 15_000
const AWAY = 160 // this far from the end, a card there is out of sight

type Item =
  | { key: string; kind: "message"; message: Message; round: ReadonlyArray<Message> }
  | { key: string; kind: "outgoing"; out: Outgoing }
  | { key: string; kind: "live"; live: LiveTurn }
  | { key: string; kind: "ask"; ask: Ask; agentId: string | null }
  | { key: string; kind: "note"; line: NoteLine }
  | { key: string; kind: "stop"; stop: Stop }
  | { key: string; kind: "kept"; memory: { id: string; scope: string; text: string } }
  | { key: string; kind: "proposed"; memory: Memory }

export default function Conversation() {
  const { id, first, from, fill } = useLocalSearchParams<{ id: string; first?: string; from?: string; fill?: string }>()
  const { device, live, agents, team, state: link, report, chatsChanged } = useLink()
  const pending = usePending()
  const [savingModel, setSavingModel] = useState(false)
  const [chat, setChat] = useState<Chat | undefined>(undefined)
  const [history, setHistory] = useState<ReadonlyArray<Message>>([])
  const [fold, setFold] = useState<ChatState>(emptyChat)
  const [gone, setGone] = useState(false)
  const box = `${device?.deviceId} ${id}`
  const outbox = useSyncExternalStore(watchOutbox, () => outboxOf(box))
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const [files, setFiles] = useState<ReadonlyArray<Attaching & { id?: string }>>([])
  const [append, setAppend] = useState<{ readonly text: string } | undefined>(undefined)
  const [moreOpen, setMoreOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [skills, setSkills] = useState<ReadonlyArray<Memory>>([])
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [quote, setQuote] = useState<Quote | undefined>(undefined) // the message being answered
  const firstSent = useRef(false)

  // The chat's title and agents, and its history (the snapshot carries only what's after the summary).
  const load = useCallback(() => {
    if (!device || !id) return
    listChats(device).then((all) => {
      const found = all.find((c) => c.id === id)
      if (found) setChat(found)
      else setGone(true)
    }, report)
    listMessages(device, id).then(setHistory, report)
  }, [device, id, report])
  useEffect(load, [load, chatsChanged])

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
    for (const l of lives.current) if (!fold.lives.some((x) => x.turnId === l.turnId)) AccessibilityInfo.announceForAccessibility(t("mobile.chat.finished", { name: agentName(agents, l.agentId) }))
    lives.current = fold.lives
  }, [fold.lives, agents])

  const messages = useMemo(() => mergeMessages(history, fold.messages), [history, fold.messages])
  const members = chat ? membersOf(chat, agents) : []
  const lead = members[0]
  const chosen = picked && members.some((a) => a.id === picked.id) ? picked : lead
  const working = fold.lives.length > 0 || fold.pending > 0
  const newest = fold.lives[fold.lives.length - 1]
  const busyName = agentName(agents, newest?.agentId ?? chosen?.id)

  // What the chat echoed leaves the outbox: once that message is out of the loaded history, its bubble mustn't return.
  useEffect(() => {
    if (unechoed(outbox, messages).length < outbox.length) setOutbox(box, (all) => unechoed(all, messages))
  }, [box, outbox, messages])

  const send = useCallback(
    (out: Outgoing) =>
      deliver(box, out, () => {
        if (!live || !id) return Promise.reject(new Error("offline"))
        const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), SEND_TIMEOUT_MS))
        const payload = out.attachmentIds?.length ? { chatId: id, clientId: out.clientId, text: out.text, attachmentIds: out.attachmentIds } : { chatId: id, clientId: out.clientId, text: out.text }
        return Promise.race([live.send(payload), timeout])
      }),
    [box, live, id]
  )
  const compose = useCallback(
    (text: string) => {
      // The files that finished uploading go with it; files alone still say something.
      const ready = files.flatMap((f) => (f.state === "ready" && f.id ? [{ id: f.id, name: f.name, mime: f.mime, uri: f.uri }] : []))
      const body = text || (ready.length ? t("composer.seeAttachments") : "")
      if (!body) return
      send({
        clientId: Base64Url.encode(getRandomBytes(12)),
        text: quote ? withQuote(quote, addressed(body, chosen, lead)) : addressed(body, chosen, lead),
        at: Date.now(),
        state: "sending",
        seen: messages.filter((m) => m.role === "user").map((m) => m.id),
        attachmentIds: ready.map((f) => f.id),
        files: ready.map((f) => ({ name: f.name, mime: f.mime, uri: f.uri }))
      })
      setFiles(failedFiles)
      setQuote(undefined)
    },
    [send, chosen, lead, messages, files, quote]
  )

  // The ContinueCard's "Continuar": "@a @b continuem", sent as the person's own message.
  const sendText = useCallback(
    (text: string) => send({ clientId: Base64Url.encode(getRandomBytes(12)), text, at: Date.now(), state: "sending", seen: messages.filter((m) => m.role === "user").map((m) => m.id) }),
    [send, messages]
  )

  // + › a photo or a file: each one uploads as soon as it's picked ("Attaching…"), so sending waits on nothing.
  const attach = useCallback(
    (picked: ReadonlyArray<Picked>) => {
      if (!device || !id) return
      const room = Math.max(0, MAX_ATTACHMENTS - files.length)
      for (const file of picked.slice(0, room)) {
        const key = Base64Url.encode(getRandomBytes(9))
        setFiles((all) => [...all, { key, name: file.name, mime: file.mime, uri: file.uri, state: "uploading" }])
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
      createChat(device, { agent: lead, projectId: chat.projectId }).then((c) => openChat(c.id, "recent"), report)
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
    const roundOf = rounds(messages)
    const timeline: Array<{ at: number; item: Item }> = messages.map((m) => ({ at: m.at, item: { key: m.id, kind: "message", message: m, round: roundOf(m) } }))
    fold.notes.forEach((n, i) => {
      const drawn = noteItem(n, agents, messages)
      if (drawn) timeline.push({ at: n.at, item: { key: `note-${i}`, ...drawn } })
      if (n.kind === "remembered") for (const m of n.memories) timeline.push({ at: n.at, item: { key: `kept-${m.id}`, kind: "kept", memory: m } })
    })
    const loose = looseAsks(messages, fold.lives, fold)
    for (const { at, ...asked } of loose) if (at !== undefined) timeline.push({ at, item: { key: asked.ask.key, kind: "ask", ...asked } })
    const out = timeline.sort((a, b) => a.at - b.at).map((x) => x.item)
    for (const o of unechoed(outbox, messages)) out.push({ key: o.clientId, kind: "outgoing", out: o })
    for (const m of proposed) out.push({ key: `proposed-${m.id}`, kind: "proposed", memory: m })
    for (const l of fold.lives) out.push({ key: l.turnId, kind: "live", live: l })
    for (const { at, ...asked } of loose) if (at === undefined) out.push({ key: asked.ask.key, kind: "ask", ...asked })
    return out.reverse() // the list is inverted: newest at the bottom, by the box
  }, [messages, fold, agents, outbox, proposed])

  const reconnecting = fold.ready && link !== "live"
  // A name on each message of another person, only in a shared channel.
  const authorOf = (m: Message) => (chat?.visibility === "shared" && m.authorPersonId && m.authorPersonId !== team.me ? (personName(team.people, m.authorPersonId) ?? t("mobile.chat.someoneElse")) : undefined)
  // Only what this person may decide has buttons; the rest is a quiet line (spec 030 D5, D6).
  const here = useMemo(() => (chat ? [chat] : undefined), [chat])
  const { mine } = useWhoDecides(fold.approvals, here)
  const mineIds = useMemo(() => new Set(mine.map((a) => a.id)), [mine])
  const list = useRef<FlatList<Item>>(null)
  const actions = useMemo<ReplyActions>(() => {
    const retry = (messageId: string) => (live && id ? live.retry(id, messageId).then(() => {}, (e: unknown) => (report(e), setNotice(t("mobile.chat.retryFailed")))) : Promise.resolve())
    const newest = messages[messages.length - 1]
    return {
      chatId: id ?? "",
      messages,
      last: working || newest?.role !== "assistant" ? undefined : newest.id,
      retry,
      retryWith: async (model, messageId) => {
        if (!device || !id) return
        // No account: the server uses the new provider's own, and naming one would need the phone's lock.
        const saved = await setChatModel(device, id, { model, effort: null }).catch((e: unknown) => (report(e), setNotice(t("mobile.model.saveFailed")), undefined))
        if (!saved) return
        setChat(saved)
        await retry(messageId)
      },
      reply: (m) => setQuote({ who: m.role === "assistant" ? agentName(agents, m.agentId) : authorOf(m), text: excerpt(m.text) }),
      goTo: (messageId) => {
        const index = items.findIndex((i) => i.key === messageId)
        if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true })
      },
      changed: load
    }
  }, [live, id, device, messages, working, agents, items, load, report, chat, team])
  const [away, setAway] = useState(false)

  return (
    <View style={styles.screen}>
      <BackTop
        place={placeName(from)}
        actions={
          <>
            <MarkButton />
            {!gone && id ? <ChannelOptionsButton chatId={id} waiting={mine.length > 0} /> : null}
          </>
        }
      />
      {reconnecting && <Notice tone="info" text={t("mobile.chat.reconnecting")} />}
      {notice && <Notice tone="info" text={notice} action={{ label: t("mobile.menu.close"), onPress: () => setNotice(undefined) }} />}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {gone ? (
          <Empty scene="offline" title={t("mobile.chat.failed")} />
        ) : !fold.ready && !history.length ? (
          <SkeletonRows count={3} label={t("mobile.recent.loading")} />
        ) : items.length === 0 ? (
          <Empty scene="chat" title={t("mobile.chat.empty")} />
        ) : (
          <ReplyCtx.Provider value={actions}>
          <FlatList
            ref={list}
            // Rows are measured as they show: a far one is reached in two steps.
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
              setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 100)
            }}
            inverted
            onScroll={(e) => setAway(e.nativeEvent.contentOffset.y > AWAY)}
            scrollEventThrottle={100}
            data={items}
            keyExtractor={(i) => i.key}
            renderItem={({ item }) => <Entry item={item} fold={fold} mine={mineIds} agents={agents} lead={lead?.id} onRetry={send} onContinue={sendText} authorOf={authorOf} device={device ?? undefined} />}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
          </ReplyCtx.Provider>
        )}
        {!gone && away && mine.length > 0 && (
          <View style={styles.back}>
            <Button compact label={t("mobile.chat.waitingYou")} onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })} />
          </View>
        )}
        {!gone && chat && <ChatBottom chat={chat} status={fold.status} agents={agents} quote={quote} onQuoteClose={() => setQuote(undefined)} onChanged={load} />}
        {!gone && chat && nobodyAnswers(chat, agents) ? (
          // Nobody to answer: no send, only the way to add an agent (the channel's options page).
          <Empty scene="agents" title={t("chat.noAgent")} body={t("chat.noAgentHint")}>
            <Button label={t("chat.addAgent")} onPress={() => router.push({ pathname: "/channel/[id]", params: { id: chat.id } })} />
          </Empty>
        ) : !gone && (
          <Composer
            placeholder={t("mobile.chat.placeholder", { name: chosen?.name ?? t("common.assistant") })}
            who={chosen}
            agents={agents}
            onWho={() => setPicking(true)}
            onSend={compose}
            working={working ? { name: busyName, onStop: stop } : undefined}
            disabled={!chat || savingModel}
            modelPicker={chat && <ModelPicker key={chat.id} chat={chat} onChange={setChat} onSaving={setSavingModel} />}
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
      <SkillsSheet open={skillsOpen} onClose={() => setSkillsOpen(false)} skills={skills} onPick={(m) => setAppend({ text: `${skillToken(m)} ` })} />
    </View>
  )
}

function Entry({ item, fold, mine, agents, lead, onRetry, onContinue, authorOf, device }: { item: Item; fold: ChatState; mine: ReadonlySet<string>; agents: ReadonlyArray<Agent>; lead: string | undefined; onRetry: (o: Outgoing) => void; onContinue: (text: string) => Promise<boolean>; authorOf: (m: Message) => string | undefined; device: Device | undefined }) {
  const cards = (agentId: string | null, asks: ReadonlyArray<Ask>) => asks.map((ask) => <AskCard key={ask.key} ask={ask} agentId={agentId} mine={mine} />)
  switch (item.kind) {
    case "message":
      return item.message.role === "user" ? <Bubble text={item.message.text} message={item.message} files={item.message.attachments} author={authorOf(item.message)} device={device} /> : isPassReply(item.message) ? <PassLine agentId={item.message.agentId} agents={agents} /> : (
        <Reply message={item.message} agents={agents} round={item.round}>
          {cards(item.message.agentId, asksOf(item.message.turnId, item.message.steps, fold))}
        </Reply>
      )
    case "outgoing":
      return <Bubble text={item.out.text} files={item.out.files} failed={item.out.state === "failed"} onRetry={() => onRetry(item.out)} device={device} />
    case "stop":
      return <ContinueCard stop={item.stop} onContinue={onContinue} />
    case "note":
      return <NoteLineView line={item.line} />
    case "kept":
      return <KeptCard memory={item.memory} fallbackAgent={lead} />
    case "proposed":
      return <MemoryCard memory={item.memory} />
    case "live":
      return (
        <LiveReply live={item.live} agents={agents}>
          {cards(item.live.agentId, asksOf(item.live.turnId, item.live.steps, fold))}
        </LiveReply>
      )
    case "ask":
      return cards(item.agentId, [item.ask])
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  back: { alignItems: "center", paddingBottom: space.s },
  list: { paddingHorizontal: margin.list, paddingVertical: space.s, gap: space.m }
})

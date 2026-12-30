// The chat's composer (GPUI `chat.rs` + `chat/send.rs`): the message box with the chat's people, skills and commands, its
// model picker under it, the queue of messages written while a reply runs, Send now, Stop, per-chat drafts, and, for a chat
// with nobody to answer, the scene that asks to add someone. Home uses `MessageBox` directly (it creates the chat itself).
import { type Quote, readQuote, withQuote } from "@zorel/client"
import { t } from "@zorel/i18n"
import { ChevronDown, Close } from "@zorel/icons"
import { AgentFace, Button, IconButton, Menu } from "@zorel/ui"
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react"
import { engine } from "../../../engine"
import { SetupNotice, useMissing } from "../../../shell/setup-notice"
import { useResource } from "../../../state/resource"
import { m as chatText } from "../messages"
import { handleOf, mentions } from "../model/labels"
import { QuoteText } from "../rows/quote-card"
import { ModelPicker, type ModelChoice } from "../model-picker"
import type { EffortLevel } from "../model-picker/rules"
import { useComposerExtras } from "./extras"
import { heldFiles, holdDraft, onRecover, readDraft, readQueue, recover, writeQueue, type QueuedDraft } from "./drafts"
import { MessageBox, type Draft, type MessageBoxHandle } from "./message-box"
import { m } from "./messages"
import { QueueTray } from "./queue-tray"
import { joinsTurn, joining, type MenuOption, type MentionAgent, type MentionTeam, type Trigger } from "./rules"
import { people, skillScopes, skills, type SkillLike } from "./sources"
import { uploadFile } from "./upload"

export { MessageBox, type Draft, type MessageBoxHandle, type MessageBoxProps } from "./message-box"
export { QueueTray } from "./queue-tray"
export { ComposerExtrasProvider, type ComposerExtras } from "./extras"
export * from "./rules"

interface ComposerChat {
  id: string
  agentIds: readonly string[]
  projectId: string | null
  model: string
  modelPinned: boolean
  accountId: string | null
  effort: EffortLevel | null
}

type ComposerCommand = "new" | "changes" | "terminal" | "set-up"

/** The message being answered. `call`: the handle of the agent who wrote it, when someone else would answer. */
export interface Answering extends Quote {
  call?: string | undefined
}

export interface ComposerHandle extends MessageBoxHandle {
  /** The next message answers this one. */
  reply(to: Answering): void
}

export interface ComposerProps {
  chat: ComposerChat
  agents: readonly MentionAgent[]
  teams: readonly MentionTeam[]
  /** The memories in reach (the composer keeps the active skills of the chat's scopes). */
  skills?: readonly SkillLike[]
  /** The project's files, for @. */
  files?: readonly string[]
  /** A reply runs: messages queue, Stop and Send now show. */
  busy: boolean
  /** The chat's state has arrived: until then `busy` says nothing, so messages wait in the queue. */
  ready?: boolean
  /** Every running reply waits on a card (approve, answer, connect): its own buttons decide, so no Stop beside Send. */
  waitsOnCard?: boolean
  /** How many replies run (the tray says "N replies ahead"). */
  repliesAhead?: number
  /** The model of the running turn: Send now joins it only for engines that take messages mid-reply. */
  runningModel?: string
  /** Who answers the next message ("Reply to Ana…"). */
  replyName?: string
  /** Overrides the placeholder ("Reply to Ada"). */
  placeholder?: string
  /** The project has a folder: "what changed" and "commands run" are offered. */
  hasFolder?: boolean
  /** A command the chat screen runs (open Home in this project, show a side tab, open a provider's page). */
  onCommand?: (command: ComposerCommand, argument?: string) => void
  /** Every agent of the chat is gone: the scene asks to add one instead of the box. */
  needsAgent?: boolean
  onAddAgent?: () => void
  /** Someone joined, the model changed, the chat was summarized or a message left: read the chats again. */
  onChatChanged?: () => void
  /** The context ring, beside Send. */
  context?: () => ReactNode
  /** Who answers the next message unless it names someone: shown in the box when the chat has more than one agent. */
  answerer?: string | undefined
  /** The one reply running has its own Stop: the box doesn't repeat it. */
  replyStops?: boolean
  ref?: Ref<ComposerHandle>
}

const clientId = () => `web-${crypto.randomUUID()}`

/** The composer on screen of each chat: a queued message that didn't go returns to it, even after a remount. */
const onScreen = new Map<string, (item: QueuedDraft, why: string) => void>()

/** The failed send in words: nobody to answer, the file that did not upload, or the message itself. */
function whyFailed(error: unknown, file?: string): string {
  if (file) return t("composer.uploadFailed", { name: file })
  return error instanceof Error && error.message.includes("ChatNeedsAgent") ? t("chat.needsAgent") : t("chat.sendFailed")
}

function ChatComposer(props: ComposerProps) {
  const { chat, agents, teams, busy, ready = true, onChatChanged, onCommand } = props
  const { bar, artifact } = useComposerExtras()
  const noAi = useMissing() === "ai" // a chat with no agent has its own scene (needsAgent)
  const artifactRef = useRef(artifact)
  artifactRef.current = artifact
  const box = useRef<MessageBoxHandle>(null)
  const [queue, setQueue] = useState<QueuedDraft[]>(() => readQueue(chat.id))
  const [answering, setAnswering] = useState<Answering | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [picked, setPicked] = useState<ModelChoice | null>(null)
  const [stuck, setStuck] = useState<string | null>(null) // why a queued message didn't go: nothing drains until the person acts
  const draining = useRef(false)
  const hold = useRef(false) // the head just left: wait for the chat to turn busy before the next one goes
  const queueRef = useRef(queue)
  const commands = useResource(() => engine.composer.commands(chat.id))
  const models = useResource(() => engine.composer.models())

  /** A written message back in the box: the quote it carried goes over the text again. */
  const unquoted = (draft: Draft, keep = false): Draft => {
    const { quote, text } = readQuote(draft.text)
    if (quote || !keep) setAnswering(quote ?? null)
    return { ...draft, text }
  }
  const setDraft = (draft: Draft) => box.current?.setDraft(unquoted(draft))
  const restore = (draft: Draft, why: string) => box.current?.restore(unquoted(draft), why)
  const reply = (to: Answering) => (setAnswering(to), box.current?.focus())
  // A failed send comes back with what was written since: a reply picked for that stays.
  useEffect(() => onRecover(chat.id, (draft, why) => box.current?.restore(unquoted(draft, true), why)), [])
  useImperativeHandle(props.ref, () => ({ focus: () => box.current?.focus(), append: (x) => box.current?.append(x), call: (x) => box.current?.call(x), setDraft, restore, reply }), [])

  const save = (next: QueuedDraft[]) => {
    queueRef.current = next
    setQueue(next)
    writeQueue(chat.id, next)
  }
  useEffect(() => {
    onScreen.set(chat.id, (item, why) => {
      save([item, ...queueRef.current])
      setStuck(why === t("chat.sendFailed") ? m("queueFailed") : why)
    })
    return () => void onScreen.delete(chat.id)
  }, [])
  const requeue = (item: QueuedDraft, why: string) => {
    const receive = onScreen.get(chat.id)
    if (receive) receive(item, why)
    else writeQueue(chat.id, [item, ...readQueue(chat.id)])
  }

  // A model picked here shows at once; the chat's own values take over when they change.
  useEffect(() => setPicked(null), [chat.model, chat.modelPinned, chat.accountId, chat.effort])
  const value: ModelChoice = picked ?? { model: chat.model, accountId: chat.accountId, effort: chat.effort, pinned: chat.modelPinned }
  const changeModel = (choice: ModelChoice) => {
    setPicked(choice)
    setProblem(null)
    engine.composer
      .patchChat(chat.id, { model: choice.model, modelPinned: choice.pinned, accountId: choice.accountId, effort: choice.effort })
      .then(() => onChatChanged?.())
      .catch((error: unknown) => {
        console.error("model:", error)
        setPicked(null)
        setProblem(m("modelFailed"))
      })
  }

  /** Adds who the text names, uploads the files and sends. Resolves to why it failed, or null. */
  const send = useCallback(
    async (draft: QueuedDraft): Promise<string | null> => {
      const members = joining(draft.text, chat.agentIds, chat.projectId, agents, teams)
      if (members) {
        try {
          await engine.composer.patchChat(chat.id, { agentIds: members })
        } catch (error) {
          console.error("join:", error)
          return t("chat.addFailed")
        }
      }
      const attachmentIds: string[] = []
      for (const file of draft.files) {
        try {
          attachmentIds.push(await uploadFile(chat.id, file))
        } catch (error) {
          console.error("upload:", error)
          return whyFailed(error, file.name)
        }
      }
      try {
        await engine.composer.send({ chatId: chat.id, clientId: draft.clientId ?? clientId(), text: draft.text, attachmentIds, ...(artifactRef.current ? { artifact: artifactRef.current } : {}) })
      } catch (error) {
        console.error("send:", error)
        return whyFailed(error)
      }
      onChatChanged?.()
      return null
    },
    [chat.id, chat.agentIds, chat.projectId, agents, teams, onChatChanged]
  )

  const deliver = async (draft: Draft) => {
    const failed = await send(draft)
    if (failed) recover(chat.id, draft, failed)
  }

  const submit = (written: Draft) => {
    const called = answering?.call && mentions(written.text).length === 0 ? `@${answering.call} ` : ""
    const draft = answering ? { ...written, text: withQuote(answering, called + written.text) } : written
    setAnswering(null)
    setStuck(null) // writing again tries the parked queue, ahead of this one
    if (props.needsAgent) return restore(draft, t("chat.needsAgent"))
    // While the queue's head is on its way, this one waits too, so they reach the engine in order.
    if (draining.current || !ready || busy || queueRef.current.length > 0) return save([...queueRef.current, draft])
    void deliver(draft)
  }

  // The chat is free: the next queued message goes, one at a time. Failed, it stays at the queue's front, parked.
  useEffect(() => {
    if (busy) hold.current = false
    if (!ready || busy || stuck || draining.current || hold.current || queue.length === 0) return
    draining.current = true
    const [head, ...rest] = queue
    const item = { ...head!, clientId: head!.clientId ?? clientId() }
    save(rest)
    void send(item).then((failed) => {
      draining.current = false
      if (failed) {
        console.error("queue:", failed)
        return requeue(item, failed)
      }
      hold.current = true
      setTimeout(() => {
        hold.current = false
        setQueue((q) => [...q]) // wake the effect if the chat never turned busy
      }, 2000)
    })
  }, [ready, busy, queue, stuck])

  const sendNow = (n: number) => {
    const draft = queueRef.current[n]
    if (!draft) return
    const others = queueRef.current.filter((_, i) => i !== n)
    setStuck(null)
    if (!busy) return save([draft, ...others]) // parked: it goes first, through the drain
    save(others)
    void (async () => {
      try {
        const ids = await Promise.all(draft.files.map((f) => uploadFile(chat.id, f)))
        const { joined } = await engine.composer.steer(chat.id, draft.text, ids)
        setNote(t(joined ? "queue.sentJoined" : "queue.sentStopped"))
        setTimeout(() => setNote(null), 6000)
      } catch (error) {
        console.error("steer:", error)
        requeue(draft, whyFailed(error))
      }
    })()
  }
  /** Takes a message out of the queue. The head is the one that didn't go: without it the others may. */
  const drop = (n: number) => {
    if (n === 0) setStuck(null)
    save(queueRef.current.filter((_, i) => i !== n))
  }
  const joins = (n: number) => joinsTurn(props.runningModel ?? chat.model, queue[n]?.files.length ?? 0)

  const stop = () => {
    engine.composer.interrupt(chat.id).catch((error: unknown) => {
      console.error("interrupt:", error)
      setProblem(m("stopFailed"))
    })
  }

  const compact = () =>
    engine.composer
      .consolidate(chat.id)
      .then(() => onChatChanged?.())
      .catch((error: unknown) => {
        console.error("compact:", error)
        setProblem(t("common.loadFailed"))
      })

  // What the menus offer here.
  const engineCommands = commands.state.kind === "ready" ? commands.state.data : []
  const modelList = models.state.kind === "ready" ? models.state.data : []
  const sources = useCallback(
    (trigger: Trigger): MenuOption[] => {
      if (trigger === "mention") {
        const files = (props.files ?? []).map((path): MenuOption => ({ id: path, label: path, hint: t("composer.file"), mark: { kind: "icon", icon: "file" } }))
        return [...people(agents, teams, chat.projectId, chat.agentIds, modelList), ...files]
      }
      if (trigger === "skill") return skills(props.skills ?? [], skillScopes(chat.projectId, chat.agentIds))
      if (trigger !== "command") return []
      const out: MenuOption[] = [
        { id: "compact", label: t("composer.command.compact"), hint: t("composer.command.compactHint"), mark: { kind: "icon", icon: "minimize" }, run: () => void compact() },
        { id: "new", label: t("composer.command.newChat"), hint: t("composer.command.newChatHint"), mark: { kind: "icon", icon: "new-chat" }, run: () => onCommand?.("new") }
      ]
      if (props.hasFolder) {
        out.push(
          { id: "changes", label: t("composer.command.changes"), hint: t("composer.command.changesHint"), mark: { kind: "icon", icon: "diff" }, run: () => onCommand?.("changes") },
          { id: "terminal", label: t("composer.command.terminal"), hint: t("composer.command.terminalHint"), mark: { kind: "icon", icon: "terminal" }, run: () => onCommand?.("terminal") }
        )
      }
      for (const c of engineCommands) out.push({ id: c.name, label: c.argumentHint ? `/${c.name} ${c.argumentHint}` : `/${c.name}`, hint: c.description, mark: { kind: "icon", icon: "terminal" } })
      return out
    },
    [agents, teams, props.skills, props.files, props.hasFolder, chat.projectId, chat.agentIds, engineCommands, modelList, onCommand]
  )

  // The + menu adds: summarize, in a project a new chat in it, with a folder what changed and the commands run.
  const more = useMemo((): MenuOption[] => {
    const out: MenuOption[] = [{ id: "summarize", label: t("composer.command.compact"), mark: { kind: "icon", icon: "minimize" }, run: () => void compact() }]
    if (chat.projectId) out.push({ id: "new-chat", label: t("composer.command.newChat"), mark: { kind: "icon", icon: "new-chat" }, run: () => onCommand?.("new") })
    if (props.hasFolder) {
      out.push({ id: "changes", label: t("composer.command.changes"), mark: { kind: "icon", icon: "diff" }, run: () => onCommand?.("changes") })
      out.push({ id: "commands-run", label: t("composer.command.terminal"), mark: { kind: "icon", icon: "terminal" }, run: () => onCommand?.("terminal") })
    }
    return out
  }, [chat.projectId, props.hasFolder, onCommand])

  if (props.needsAgent) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface p-6 text-center text-fg-secondary">
        <p>{t("chat.needsAgent")}</p>
        <Button variant="primary" onPress={() => props.onAddAgent?.()}>{t("chat.addAgent")}</Button>
      </div>
    )
  }

  const picker = <ModelPicker value={value} onChange={changeModel} automatic above onSetUp={onCommand && ((provider) => onCommand("set-up", provider))} />
  const members = chat.agentIds.flatMap((id) => agents.find((a) => a.id === id) ?? [])
  const answerer = members.find((a) => a.id === props.answerer)
  // Picking someone calls them in the text: that is how the next message reaches them.
  const who = answerer && members.length > 1 ? (
    <Menu
      trigger={
        <Button variant="ghost" size="sm" className="min-w-0 gap-1.5 px-2 text-fg-muted touch:h-11" aria-label={chatText("answers", { name: answerer.name })}>
          <AgentFace name={answerer.name} color={answerer.color} position={agents.indexOf(answerer)} size={20} />
          <span className="max-w-28 truncate">{answerer.name}</span>
          <ChevronDown size={16} aria-hidden />
        </Button>
      }
      items={members.map((a) => ({ id: a.id, label: a.name, checked: a.id === answerer.id }))}
      onAction={(id) => {
        const picked = members.find((a) => a.id === id)
        if (picked) setTimeout(() => box.current?.call(handleOf(picked.name))) // after the menu has closed and given focus back
      }}
    />
  ) : null

  const placeholder = answering?.who ? t("chat.replyTo", { name: answering.who }) : props.placeholder ?? (props.replyName ? t("chat.replyTo", { name: props.replyName }) : t("composer.placeholder"))
  return (
    <div>
      <QueueTray
        texts={queue.map((d) => readQuote(d.text).text)}
        busy={busy}
        parked={stuck !== null}
        repliesAhead={props.repliesAhead ?? 0}
        joins={joins}
        onSendNow={sendNow}
        onEdit={(n) => {
          const draft = queueRef.current[n]
          if (!draft) return
          drop(n)
          setDraft(draft)
        }}
        onRemove={drop}
      />
      {note && <p className="m-0 px-3 text-small text-fg-dim" role="status">{note}</p>}
      {noAi && <div className="mb-2"><SetupNotice missing="ai" /></div>}
      <MessageBox
        ref={box}
        placeholder={placeholder}
        blocked={() => (noAi ? "" : null)}
        sources={sources}
        more={more}
        queueing={busy}
        onStop={busy && !props.waitsOnCard && !props.replyStops ? stop : undefined}
        onSubmit={submit}
        onEscape={answering ? () => setAnswering(null) : undefined}
        above={answering && (
          <div className="mb-1.5 flex items-start gap-2 rounded-item bg-control py-1.5 pr-1.5 pl-2.5 text-fg-secondary" data-testid="answering">
            <QuoteText quote={answering} />
            <IconButton size="xs" icon={Close} label={m("noReply")} onPress={() => (setAnswering(null), box.current?.focus())} />
          </div>
        )}
        initialText={readDraft(chat.id)}
        initialFiles={heldFiles(chat.id)}
        onDraftChange={(draft) => holdDraft(chat.id, draft)}
        autoFocus
        bar={bar}
        tools={
          <>
            {who}
            {picker}
            <span className="hidden flex-1 phone:block" />
            {props.context?.()}
          </>
        }
      />
      {(stuck ?? problem) && <p className="m-0 px-1 text-danger" role="alert">{stuck ?? problem}</p>}
    </div>
  )
}

/** The chat's composer. Keyed by the chat: switching chats starts its draft, queue and model from that chat's own. */
export function Composer(props: ComposerProps) {
  return <ChatComposer key={props.chat.id} {...props} />
}

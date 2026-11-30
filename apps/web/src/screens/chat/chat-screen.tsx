// One chat (chat.rs): the timeline in a virtualised list that follows the tail, then what waits for you, the queue and the
// message box with the chat's context meter. Beside it, the side panels, a task a teammate was given, and a crew member's
// session. The state is the chat's event stream folded by the contract's reducer; the rows read it through one context.
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { PanelRight, Search, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { ApprovalCard } from "../inbox/approval-card"
import { approvalTitle, isQuestion } from "../../shell/rules"
import { ResumeNotice, Waits } from "./bottom"
import { ChatProvider, toneOf, type ChatActions, type ChatCtxValue, type SendState } from "./chat-context"
import { ContextMeter, useContextUsage } from "./context-meter"
import { Copies } from "./copies"
import { CrewDrawer } from "./crew-drawer"
import { RewindDialog, UndoDialog } from "./dialogs"
import { FindBar } from "./find-bar"
import { MarkdownProvider, copyText, type MarkdownEnv } from "./markdown"
import { m } from "./messages"
import { agentName, chatTitle, handleOf } from "./model/labels"
import { overridesOf } from "./model/builder"
import { shownCopies } from "./model/copies"
import { findLast, followUpName, proposalOf, wantedRows, type Row } from "./model/rules"
import { Composer, PendingTray, type ComposerHandle, type Outcome } from "./composer"
import { ChatProcesses, MemberPicker, Panels, useChatContext, type ChangedTurn, type PanelRequest } from "./panels"
import { TopBar } from "../../shell/top-bar"
import { TraceOverlay } from "./trace-overlay"
import { Transcript } from "./transcript"
import { useChatData } from "./use-chat-data"
import { useChatLog } from "./use-chat-log"

const none: never[] = []
const MARK_MS = 2400
const COPIED_MS = 1200

export function ChatScreen({ chatId, embedded = false, onOpenTask }: { chatId: string; embedded?: boolean; onOpenTask?: (chatId: string) => void }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const data = useChatData()
  const { chat, failure, edit } = useChatLog(chatId)
  const record = data.chats.find((c) => c.id === chatId)
  const busy = chat.pending > 0 || chat.lives.length > 0

  // ---- what is open, copied, marked ----
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [copied, setCopied] = useState<string>()
  const [marked, setMarked] = useState<string>()
  const [reveal, setReveal] = useState<{ key: string; nonce: number }>()
  const [sending, setSending] = useState<Readonly<Record<number, SendState>>>({})
  const [undoErrors, setUndoErrors] = useState<Readonly<Record<string, string>>>({})
  const [trace, setTrace] = useState<string>()
  const [task, setTask] = useState<string>()
  const [crew, setCrew] = useState<string>()
  const [rewinding, setRewinding] = useState<{ id: string; at: number }>()
  const [undoing, setUndoing] = useState<string>()
  // A decision that arrived after its request ended (decided elsewhere, or expired): the engine says so, the tray says it is gone.
  const [gone, setGone] = useState(false)
  const [finding, setFinding] = useState(false)
  const [panel, setPanel] = useState<{ open: boolean; request: PanelRequest | null }>({ open: false, request: null })
  const composer = useRef<ComposerHandle>(null)
  const panelsData = useChatContext(chatId).state
  const seq = useRef(0)
  const nonce = useRef(0)

  // ---- the Builder: Zorel's direct chat creates agents ----
  const lead = data.agents.find((a) => a.id === record?.agentIds[0])
  const builder = record?.agentIds.length === 1 && lead?.builtin === "zorel"
  const proposal = builder ? proposalOf(chat.approvals) : undefined
  const [builderBusy, setBuilderBusy] = useState(false)
  useEffect(() => {
    if (builderBusy && !busy) setBuilderBusy(false)
  }, [busy, builderBusy])

  const memberIds = record?.agentIds ?? []
  const liveAgents = data.agents.filter((a) => a.archivedAt === null)
  const orphaned = !!record && !memberIds.some((id) => liveAgents.some((a) => a.id === id))
  const usage = useContextUsage(chatId, `${chat.messages.length}:${chat.lives.length}`)

  // ---- rows ----
  const rows: Row[] = useMemo(
    () => wantedRows({ chat, chatId, summary: record?.summary ?? "", memories: data.memories, ...(builder ? { builder: { busy: builderBusy } } : {}) }),
    [chat, chatId, record?.summary, data.memories, builder, builderBusy]
  )

  // A link to a message (?at=): scrolled into view and marked for a moment, once it is in the chat.
  const target = embedded ? null : params.get("at")
  const mark = useCallback((id: string) => {
    setMarked(id)
    setReveal({ key: id, nonce: ++nonce.current })
  }, [])
  useEffect(() => {
    if (target && chat.messages.some((x) => x.id === target)) mark(target)
  }, [target, chat.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!marked) return
    const id = setTimeout(() => setMarked(undefined), MARK_MS)
    return () => clearTimeout(id)
  }, [marked])

  // Ctrl/Cmd+F finds in this chat.
  useEffect(() => {
    if (embedded) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && !event.shiftKey) {
        event.preventDefault()
        setFinding(true)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [embedded])

  // ---- intents ----
  const toggle = useCallback((key: string) => setOpen((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next }), [])
  const copy = useCallback((id: string, text: string) => {
    copyText(text).then(
      () => {
        setCopied(id)
        setTimeout(() => setCopied((now) => (now === id ? undefined : now)), COPIED_MS)
      },
      (error: unknown) => console.error("copy failed", error)
    )
  }, [])
  const report = (what: string) => (error: unknown) => console.error(what, error)
  const onDecideFailed = useCallback((error: unknown) => {
    if (engine.chats.isApprovalGone(error)) setGone(true)
    else console.error("decide", error)
  }, [])
  const openTask = useCallback((id: string) => (onOpenTask ? onOpenTask(id) : setTask(id)), [onOpenTask])

  const actions: ChatActions = useMemo(
    () => ({
      retry: (messageId) => void engine.chats.retry(chatId, messageId).catch(report("retry")),
      retryWith: (model, messageId) =>
        void engine.chats
          .patch(chatId, { model, accountId: null, effort: null })
          .then(() => engine.chats.retry(chatId, messageId))
          .catch(report("retry with another model")),
      stop: (turnId) => void engine.chats.interrupt(chatId, turnId).catch(report("interrupt")),
      askRewind: (id, at) => setRewinding({ id, at }),
      askUndo: setUndoing,
      openTrace: setTrace,
      openTask,
      openAgent: (id) => navigate(`/agents/${id}`),
      viewChanges: (turn) => setPanel({ open: true, request: { seq: ++seq.current, kind: "turn", turn } }),
      openBrowser: (owner) => setPanel({ open: true, request: { seq: ++seq.current, kind: "browser", owner, full: true } }),
      forgetMemory: (id) => void engine.chats.forgetMemory(id).catch(report("forget")),
      continueChain: (note, text) => {
        setSending((now) => ({ ...now, [note]: "sending" }))
        engine.chats.send(chatId, { text }).then(
          () => setSending(({ [note]: _gone, ...rest }) => rest),
          (error: unknown) => (console.error("continue", error), setSending((now) => ({ ...now, [note]: "failed" })))
        )
      },
      openPending: () => navigate("/inbox"),
      say: (text) => void engine.chats.send(chatId, { text }).catch(report("send")),
      decideProposal: (approve, overrides) => {
        if (!proposal) return
        setBuilderBusy(true)
        // What "Edit first" changed goes with Create: one override per proposed agent (empty: it stands as proposed).
        const count = proposal.proposal?.kind === "create" ? proposal.proposal.agents.length : 0
        engine.chats
          .decide(proposal.id, approve ? "approved" : "denied", approve ? { overrides: overrides ?? overridesOf(count, []) } : {})
          .catch((error: unknown) => (onDecideFailed(error), setBuilderBusy(false)))
      },
      moveMemory: (id, scope) => void engine.chats.moveMemory(id, scope).catch(report("move memory")),
      toggle,
      copy
    }),
    [chatId, copy, navigate, onDecideFailed, openTask, proposal, toggle]
  )

  // ---- the context every row reads ----
  const names = useMemo(() => ({ agents: data.agents, accounts: data.accounts, models: data.models }), [data.agents, data.accounts, data.models])
  const value: ChatCtxValue = {
    chatId, chat, record, agents: data.agents, chats: data.chats, models: data.models, accounts: data.accounts, memories: data.memories, names,
    me: panelsData.kind === "ready" ? panelsData.data.me : undefined,
    people: panelsData.kind === "ready" ? panelsData.data.people : none,
    projects: panelsData.kind === "ready" ? panelsData.data.projects : none,
    busy, builder: !!builder, builderBusy, open, copied, marked, sending, undoErrors, actions
  }
  const env: MarkdownEnv = useMemo(
    () => ({
      people: new Map(data.agents.filter((a) => a.archivedAt === null).map((a) => [handleOf(a.name), { id: a.id, name: a.name, ...toneOf(data.agents, a.id) }])),
      titles: new Map(data.chats.map((c) => [c.id, chatTitle(c)])),
      openAgent: (id) => navigate(`/agents/${id}`),
      openTask
    }),
    [data.agents, data.chats, navigate, openTask]
  )

  // ---- dialogs and small actions ----
  const hasLaterChanges = (at: number) => chat.messages.some((x) => x.at >= at && x.changes.length > 0 && x.revertedAt === null)
  const undo = (turn: string) => {
    edit((s) => ({ ...s, messages: s.messages.map((x) => (x.turnId === turn ? { ...x, revertedAt: Date.now() } : x)) }))
    setUndoErrors(({ [turn]: _gone, ...rest }) => rest)
    engine.chats.undoTurn(turn).catch((error: unknown) => {
      console.error("undo", error)
      const files = engine.chats.conflictFiles(error)
      edit((s) => ({ ...s, messages: s.messages.map((x) => (x.turnId === turn ? { ...x, revertedAt: null } : x)) }))
      setUndoErrors((now) => ({ ...now, [turn]: files ? t("workspace.undoConflict", { files: files.join(", ") }) : t("workspace.undoFailed") }))
    })
  }
  const compact = () => void engine.chats.compact(chatId).then(usage.reload, report("compact"))
  const setTeam = (agentIds: string[], model?: string) => void engine.chats.patch(chatId, { agentIds, ...(model ? { model } : {}) }).catch(report("team"))

  const hint = proposal ? t("builder.changePlaceholder") : (() => {
    const name = followUpName(chat.messages, data.agents, memberIds) ?? lead?.name
    return name ? t("chat.replyTo", { name }) : t("composer.placeholder")
  })()
  // Decisions that wait on you: yes-or-no asks go to the tray above the box, a question keeps its card with the answer box.
  const waitingOn = chat.approvals.filter((a) => !(builder && a.tool === "zorel_create_agent"))
  const questions = waitingOn.filter((a) => isQuestion(a))
  const decisions = waitingOn
    .filter((a) => !isQuestion(a))
    .map((a) => ({ id: a.id, agentName: agentName(data.agents, a.agentId), title: approvalTitle(a, agentName(data.agents, a.agentId)), canAlways: a.alwaysKey !== null }))
  const decide = (id: string, outcome: Outcome, reason?: string) => {
    setGone(false)
    void engine.chats.decide(id, outcome, reason ? { reason } : {}).catch(onDecideFailed)
  }
  const turns: ChangedTurn[] = chat.messages.flatMap((x) =>
    x.turnId && x.changes.length > 0 ? [{ turnId: x.turnId, agentId: x.agentId, agentName: agentName(data.agents, x.agentId), at: x.at, revertedAt: x.revertedAt, changes: x.changes.map((c) => ({ path: c.path, status: c.status, added: c.added, removed: c.removed })) }] : []
  )
  const panelData = panelsData.kind === "ready" ? panelsData.data : undefined
  const mentionAgents = data.agents.map((a) => ({ id: a.id, name: a.name, title: a.title, model: a.model, color: a.color ?? null, builtin: a.builtin ?? null, archivedAt: a.archivedAt, projectId: a.projectId }))
  const command = (name: "new" | "changes" | "terminal" | "set-up", argument?: string) => {
    if (name === "new") navigate("/")
    else if (name === "set-up") navigate(argument ? `/settings/providers/${argument}` : "/settings/providers")
    else setPanel({ open: true, request: { seq: ++seq.current, kind: "tab", tab: name } })
  }

  if (data.loaded && !record) return <p className="chat-note">{m("chatMissing")}</p>

  return (
    <ChatProvider value={value}>
      <MarkdownProvider value={env}>
        <div className="chat-screen" data-embedded={embedded}>
          <div className="chat-main">
            {embedded ? null : (
              <TopBar title={record ? chatTitle(record) : t("chat.untitled")}>
                {panelData ? <ChatProcesses chatId={chatId} agentName={(id) => agentName(data.agents, id)} refreshKey={chat.status} onSeeAll={() => navigate("/settings/processes")} /> : null}
                {panelData ? <MemberPicker chatId={chatId} ctx={panelData} onSession={(id) => setCrew(crew === id ? undefined : id)} /> : null}
                <IconButton icon={Search} label={m("findLabel")} onPress={() => setFinding(true)} />
                <IconButton icon={PanelRight} label={t("workspace.openPanel")} onPress={() => setPanel((p) => ({ ...p, open: !p.open }))} />
              </TopBar>
            )}
            {finding ? <FindBar messages={chat.messages} onMatch={(i) => { const id = i === undefined ? undefined : chat.messages[i]?.id; if (id) mark(id) }} onClose={() => (setFinding(false), setMarked(undefined))} /> : null}
            {failure ? <p className="chat-note chat-tone-danger" role="alert">{failure}</p> : null}
            <Transcript rows={rows} loaded={chat.ready} reveal={reveal} label={m("transcript")} />
            <div className="chat-bottom">
              {questions.map((a) => (
                <ApprovalCard key={a.id} approval={a} face={false} onDecide={decide} />
              ))}
              {record?.resumeAt ? <ResumeNotice at={record.resumeAt} onCancel={() => void engine.chats.patch(chatId, { resumeAt: null }).catch(report("resume"))} /> : null}
              <Waits />
              {gone ? <p className="chat-note chat-small chat-tone-muted" role="status">{t("chat.approvalGone")}</p> : null}
              {!orphaned && decisions.length > 0 ? <PendingTray decisions={decisions} onDecide={decide} /> : null}
              {record ? <Copies chatId={chatId} copies={shownCopies(record.agentWorktrees, engine.chats.logic.workingAgents(chat.status), (id) => agentName(data.agents, id))} /> : null}
              {record ? (
                <Composer
                  ref={composer}
                  chat={{ id: record.id, agentIds: record.agentIds, projectId: record.projectId, model: record.model, modelPinned: record.modelPinned, accountId: record.accountId, effort: record.effort }}
                  agents={mentionAgents}
                  teams={data.teams}
                  skills={data.memories}
                  busy={busy}
                  repliesAhead={Math.max(chat.pending, chat.lives.length)}
                  runningModel={chat.lives[0]?.model}
                  placeholder={hint}
                  hasFolder={panelData?.folder != null}
                  onCommand={command}
                  needsAgent={orphaned}
                  interceptSubmit={(text) => {
                    // With the Builder's proposal out, what you write asks for a change: the proposal is declined with your words.
                    if (!proposal) return false
                    decide(proposal.id, "denied", text)
                    return true
                  }}
                  onChatChanged={() => void 0}
                  context={<ContextMeter usage={usage.usage} reload={usage.reload} onCompact={compact} onNewChat={() => navigate("/")} />}
                />
              ) : null}
            </div>
          </div>
          {embedded || !panel.open ? null : <Panels chatId={chatId} turns={turns} workingAgentId={chat.lives[0]?.agentId ?? null} onAddToChat={(text) => composer.current?.append(text)} onClose={() => setPanel({ open: false, request: null })} request={panel.request} />}
          {task && !embedded ? <TaskPanel id={task} onClose={() => setTask(undefined)} /> : null}
          {crew && !embedded ? (
            <CrewDrawer
              agentId={crew}
              now={Date.now()}
              onClose={() => setCrew(undefined)}
              onLead={() => {
                const a = data.agents.find((x) => x.id === crew)
                if (a) setTeam([crew, ...memberIds.filter((id) => id !== crew)], a.model)
              }}
              onRemove={() => (setTeam(memberIds.filter((id) => id !== crew)), setCrew(undefined))}
            />
          ) : null}
        </div>
        {trace ? <TraceOverlay turnId={trace} onClose={() => setTrace(undefined)} /> : null}
        {rewinding ? (
          <RewindDialog
            chatId={chatId}
            messageId={rewinding.id}
            hasChanges={hasLaterChanges(rewinding.at)}
            onClose={() => setRewinding(undefined)}
            onDone={(text) => {
              // The engine went back: the messages from there on leave the timeline and the text returns to the box.
              const at = rewinding.at
              edit((s) => ({ ...s, messages: s.messages.filter((x) => x.at < at) }))
              composer.current?.setDraft({ text, files: [] })
              setRewinding(undefined)
            }}
          />
        ) : null}
        {undoing ? <UndoDialog onConfirm={() => undo(undoing)} onClose={() => setUndoing(undefined)} /> : null}
      </MarkdownProvider>
    </ChatProvider>
  )
}

/** A task a teammate was given from this chat, open beside it: who does it and its title, Open full screen, close; its conversation under. */
function TaskPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const navigate = useNavigate()
  const data = useChatData()
  const record = data.chats.find((c) => c.id === id)
  const tone = toneOf(data.agents, record?.agentIds[0])
  return (
    <aside className="chat-task-panel chat-slide" aria-label={t("task.panel", { title: record ? chatTitle(record) : "" })}>
      <header>
        <AgentFace color={tone.color} position={tone.position} size={22} />
        <strong>{record ? chatTitle(record) : ""}</strong>
        <Button variant="ghost" size="sm" onPress={() => navigate(`/chat/${id}`)}>{t("task.openFull")}</Button>
        <IconButton icon={X} label={t("task.close")} onPress={onClose} />
      </header>
      <div className="chat-task-body">
        <ChatScreen chatId={id} embedded />
      </div>
    </aside>
  )
}

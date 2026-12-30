// One chat (chat.rs): the timeline in a virtualised list that follows the tail, then what waits for you, the queue and the
// message box with the chat's context meter. Beside it, the side panels, a task a teammate was given, and a crew member's
// session. The state is the chat's event stream folded by the contract's reducer; the rows read it through one context.
import { excerpt, proposalOf, shownCopies } from "@zorel/client"
import type { SelectionContext } from "@zorel/client"
import { locale, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, Presence, SidePanel, cx } from "@zorel/ui"
import { PanelRight, Search, Close, More, People, Server, ChevronRight } from "@zorel/icons"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import type { QuestionDraft } from "../inbox/approval-card"
import { usePhone } from "../../shell/phone-nav"
import { isQuestion } from "../../shell/rules"
import { useShell } from "../../shell/store"
import { ResumeNotice, Waits, WorkLine } from "./bottom"
import { ChatProvider, toneOf, type ChatActions, type ChatCtxValue, type Outcome, type SendState } from "./chat-context"
import { ContextMeter, useContextUsage } from "./context-meter"
import { Copies } from "./copies"
import { CrewDrawer } from "./crew-drawer"
import { RewindDialog, UndoDialog } from "./dialogs"
import { FindBar } from "./find-bar"
import { Markdown, MarkdownProvider, copyText, type MarkdownEnv } from "./markdown"
import { m } from "./messages"
import { agentName, chatTitle, handleOf, taskName } from "./model/labels"
import { foreignAuthor } from "./people"
import { followUpName, handoffsOf, turnMarks, waitsOnCard, wantedRows, workKey, type Row } from "./model/rules"
import { foldable, foldedOf, partOf, resultOf, worksOf } from "./model/works"
import { AnswerButton, AnswerDialog } from "./rows/answer-dialog"
import { PartState } from "./rows/work-card"
import { stateOf, workChat } from "../tasks/rules"
import { TaskDrawer } from "../tasks/task-drawer"
import { useResource } from "../../state/resource"
import { Composer, ComposerExtrasProvider, type ComposerHandle } from "./composer"
import { ChatProcesses, MemberPicker, Panels, PinnedTabs, useChatContext, useGitStatus, type ChangedTurn, type PanelRequest } from "./panels"
import { projectCrew } from "../../shell/crew"
import { useShortcut } from "../../shell/shortcuts"
import { TopBar } from "../../shell/top-bar"
import { TraceOverlay } from "./trace-overlay"
import { pruneReadings } from "./reading-position"
import { type Ask, Transcript } from "./transcript"
import { useChatData } from "./use-chat-data"
import { useChatLog } from "./use-chat-log"
import { useTaskState } from "./use-task-state"
import { WaitDrawer } from "./wait-drawer"
import type { Message } from "./types"
import { TONE } from "./ui"

const none: never[] = []
const NOTE = "m-0 px-6 py-3 text-fg-muted"
/** The state line of a task panel, by state (a dictionary: Tailwind needs whole class names). */
const TASK_STATE_TONE: Record<string, string> = { needs: "text-warning", blocked: "text-danger", yours: "text-accent-text", working: "text-accent-text", waiting: "text-fg-muted", queued: "text-fg-dim", done: "text-success" }
// The editors are big and only needed once an artifact is opened: their own chunk.
const ArtifactDialog = lazy(() => import("../../artifacts/shell/artifact-dialog").then((mod) => ({ default: mod.ArtifactDialog })))

/** Over the chat when there is no room beside it (the same as a task's). */
const BESIDE = "@max-[56rem]:absolute @max-[56rem]:inset-y-0 @max-[56rem]:right-0 @max-[56rem]:z-5 @max-[56rem]:shadow-float"
const NO_IDS: ReadonlySet<string> = new Set()
const MARK_MS = 2400
const COPIED_MS = 1200

interface ChatScreenProps {
  chatId: string
  embedded?: boolean
  onOpenTask?: (chatId: string) => void
  /** The place shows what a command prints itself (a task's drawer); else it opens in this chat. */
  onOpenWait?: (id: string) => void
  /** Inside the box's bar (the Conversa panel's context chips). */
  bar?: ReactNode
  /** The artifact open beside this chat and its selection: each message carries it to the turn. */
  artifact?: SelectionContext | null
}

const OLDER_PAGE = 100

export function ChatScreen({ chatId, embedded = false, onOpenTask, onOpenWait, bar, artifact }: ChatScreenProps) {
  const navigate = useNavigate()
  const phone = usePhone()
  // On a phone the header's "…" opens what the faces and the processes button open on wider windows.
  const [fromMore, setFromMore] = useState<"people" | "processes">()
  const [processes, setProcesses] = useState(0)
  const [params] = useSearchParams()
  const data = useChatData()
  const { chat, failure, edit } = useChatLog(chatId)
  // Earlier messages, a page at a time, when the list is scrolled to its top; a page shorter than asked is the last one.
  const loadingOlder = useRef(false)
  const loadOlder = useCallback(async () => {
    const first = chat.messages[0]
    if (!first || loadingOlder.current) return
    loadingOlder.current = true
    try {
      const page = await engine.chats.older(chatId, first.at, OLDER_PAGE)
      edit((s) => ({ ...s, messages: [...page.filter((p) => !s.messages.some((x) => x.id === p.id)), ...s.messages], hasOlder: page.length >= OLDER_PAGE }))
    } catch (error) {
      console.error("older messages", error)
    } finally {
      loadingOlder.current = false
    }
  }, [chat.messages, chatId, edit])
  const record = data.chats.find((c) => c.id === chatId)
  const busy = chat.pending > 0 || chat.lives.length > 0

  // ---- what is open, copied, marked ----
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [copied, setCopied] = useState<string>()
  const [marked, setMarked] = useState<string>()
  const [reveal, setReveal] = useState<{ key: string; nonce: number }>()
  const [sending, setSending] = useState<Readonly<Record<number, SendState>>>({})
  const [undoErrors, setUndoErrors] = useState<Readonly<Record<string, string>>>({})
  const [drafts, setDrafts] = useState<Readonly<Record<string, QuestionDraft>>>({})
  const [trace, setTrace] = useState<string>()
  // The task open beside the chat, by its id or its own chat's, or the command (one takes the other's place); the request being answered; the cards out of sight.
  const [task, setTask] = useState<string>()
  const [waitOpen, setWaitOpen] = useState<string>()
  const [answering, setAnswering] = useState<string>()
  const [hiddenWorks, setHiddenWorks] = useState<ReadonlySet<string>>(NO_IDS)
  const [stopping, setStopping] = useState<ReadonlySet<string>>(NO_IDS)
  const [crew, setCrew] = useState<string>()
  const [rewinding, setRewinding] = useState<{ id: string; at: number }>()
  const [undoing, setUndoing] = useState<string>()
  const [artifactOpen, setArtifactOpen] = useState<string>()
  // A decision that arrived after its request ended (decided elsewhere, or expired): the engine says so, a line above the box says it is gone.
  // Or one only an admin may make.
  const [refused, setRefused] = useState<"chat.approvalGone" | "agent.perm.adminsOnly">()
  const [finding, setFinding] = useState(false)
  const [panel, setPanel] = useState<{ open: boolean; request: PanelRequest | null }>({ open: false, request: null })
  const composer = useRef<ComposerHandle>(null)
  const panelsData = useChatContext(chatId).state
  useGitStatus(chatId, panelsData.kind === "ready" && !embedded ? panelsData.data.folder : null) // asked ahead for the side panel
  const seq = useRef(0)
  const nonce = useRef(0)

  const lead = data.agents.find((a) => a.id === record?.agentIds[0])
  // ---- an agent's proposal of new agents: its card at the end of the chat (spec 042) ----
  const proposal = proposalOf(chat.approvals)
  const [deciding, setDeciding] = useState(false)
  const { approvals: allApprovals, statuses: allStatuses } = useShell() // a task handed from here asks in the row that handed it
  useEffect(() => {
    if (!proposal) setDeciding(false)
  }, [proposal])

  const memberIds = record?.agentIds ?? []
  const liveAgents = data.agents.filter((a) => a.archivedAt === null)
  const orphaned = !!record && !memberIds.some((id) => liveAgents.some((a) => a.id === id))
  const usage = useContextUsage(chatId, `${chat.messages.length}:${chat.lives.length}`)

  // ---- rows ----
  const marks = useMemo(() => turnMarks(chat.messages), [chat.messages])
  const handoffs = useMemo(() => handoffsOf(data.chats, chatId), [data.chats, chatId])
  // The requests that became several tasks: a card each, in place of those tasks' lines and reports (spec 062).
  const asked = useResource(() => engine.tasks.ofRequests(chatId), ["tasks"], `request-tasks:${chatId}`).state
  const requestTasks = asked.kind === "ready" ? asked.data : none
  const statuses = useMemo(() => Object.fromEntries(allStatuses), [allStatuses])
  const leftNow = useResource(engine.tasks.runningWaits, ["tasks"], "waits").state
  const running = leftNow.kind === "ready" ? leftNow.data : none
  const works = useMemo(() => worksOf({ chatId, tasks: requestTasks, messages: chat.messages, approvals: allApprovals, statuses, running }), [chatId, requestTasks, chat.messages, allApprovals, statuses, running])
  const folded = useMemo(() => foldedOf(works), [works])
  const left = useResource(() => engine.tasks.waits(chatId), ["tasks"], `waits:${chatId}`).state // commands left running (spec 063)
  const waits = left.kind === "ready" ? left.data : none
  const seeWorks = useCallback((ids: ReadonlySet<string>) => setHiddenWorks((was) => (was.size === ids.size && [...ids].every((id) => was.has(id)) ? was : ids)), [])
  /** Where a message is: its own row, or the card its report is in. */
  const rowOf = (key: string) => {
    const told = chat.messages.find((x) => x.id === key)
    const work = told && works.find((w) => w.parts.some((p) => p.task.taskChatId && p.task.taskChatId === foldable(told)))
    return work ? workKey(work.id) : key
  }
  const rows: Row[] = useMemo(
    () => wantedRows({ chat, chatId, summary: record?.summary ?? "", memories: data.memories, handoffs, works, folded, waits }),
    [chat, chatId, record?.summary, data.memories, handoffs, works, folded, waits]
  )
  // A task chat says whose task it is: the chat it was handed from.
  const origin = record?.parentId ? data.chats.find((c) => c.id === record.parentId) : undefined

  // A link to a message (?at=): scrolled into view and marked for a moment, once it is in the chat.
  const target = embedded ? null : params.get("at")
  const mark = useCallback((id: string) => {
    setMarked(id)
    setReveal({ key: id, nonce: ++nonce.current })
  }, [])
  useEffect(() => {
    if (target && chat.messages.some((x) => x.id === target)) mark(target)
  }, [target, chat.ready])
  useEffect(() => {
    if (!marked) return
    const id = setTimeout(() => setMarked(undefined), MARK_MS)
    return () => clearTimeout(id)
  }, [marked])

  // The reading places of chats that no longer exist leave this computer's storage once the chats are known.
  useEffect(() => {
    if (!embedded && data.loaded) pruneReadings(new Set(data.chats.map((c) => c.id)))
  }, [embedded, data.loaded])

  // Mod+F finds in this chat (not in the one embedded in another screen, where the browser's find stays).
  useShortcut("chatFind", () => setFinding(true), { enabled: !embedded && !artifactOpen })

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
    if (engine.chats.isApprovalGone(error)) setRefused("chat.approvalGone")
    else if (engine.chats.isAdminsOnly(error)) setRefused("agent.perm.adminsOnly")
    else console.error("decide", error)
  }, [])
  const openTask = useCallback((id: string) => (onOpenTask ? onOpenTask(id) : (setTask(id), setWaitOpen(undefined))), [onOpenTask])
  const openPart = useCallback((id: string) => {
    const part = onOpenTask && requestTasks.find((x) => x.id === id)
    part ? onOpenTask(workChat(part)) : (setTask(id), setWaitOpen(undefined))
  }, [onOpenTask, requestTasks])
  const openWait = useCallback((id: string) => {
    if (onOpenWait) return onOpenWait(id)
    setTask(undefined)
    setWaitOpen((now) => (now === id ? undefined : id))
  }, [onOpenWait])
  // The one way a card is decided. A card is decided once: Enter twice must not send a second answer, which the engine would refuse as gone.
  const sent = useRef(new Set<string>())
  const decide = useCallback((id: string, outcome: Outcome, reason?: string) => {
    if (sent.current.has(id)) return
    sent.current.add(id)
    setRefused(undefined)
    const actionHash = [...chat.approvals, ...allApprovals].find((a) => a.id === id)?.actionHash ?? undefined // the card's own: a stale one is refused
    engine.chats.decide(id, outcome, { ...(reason && { reason }), ...(actionHash && { actionHash }) }).catch((error: unknown) => {
      sent.current.delete(id)
      onDecideFailed(error)
    })
  }, [onDecideFailed, chat.approvals, allApprovals])

  const replyTo = useRef<(message: Message) => void>(() => {}) // set below, once who answers next is known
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
      openPart,
      answer: setAnswering,
      openWait,
      stopWait: (id) => {
        setStopping((now) => new Set(now).add(id))
        engine.tasks.stopWait(chatId, id).catch(report("stop a command")).finally(() => setStopping((now) => new Set([...now].filter((x) => x !== id))))
      },
      openAgent: (id) => navigate(`/agents/${id}`),
      decide,
      draft: (id, draft) => setDrafts((now) => ({ ...now, [id]: draft })),
      viewChanges: (turn) => setPanel({ open: true, request: { seq: ++seq.current, kind: "turn", turn } }),
      openBrowser: (owner) => setPanel({ open: true, request: { seq: ++seq.current, kind: "browser", owner, full: true } }),
      openArtifact: setArtifactOpen,
      forgetMemory: (id) => void engine.chats.forgetMemory(id).catch(report("forget")),
      continueChain: (note, text) => {
        setSending((now) => ({ ...now, [note]: "sending" }))
        engine.chats.send(chatId, { text, goesOn: true }).then(
          () => setSending(({ [note]: _gone, ...rest }) => rest),
          (error: unknown) => (console.error("continue", error), setSending((now) => ({ ...now, [note]: "failed" })))
        )
      },
      decideProposal: (approve, overrides) => {
        if (!proposal) return
        setDeciding(true)
        // What was edited goes with Create: one override per proposed agent (empty: it stands as proposed).
        engine.chats
          .decide(proposal.id, approve ? "approved" : "denied", approve && overrides ? { overrides } : {})
          .catch((error: unknown) => (onDecideFailed(error), setDeciding(false)))
      },
      moveMemory: (id, scope) => void engine.chats.moveMemory(id, scope).catch(report("move memory")),
      toggle,
      copy,
      reply: (message) => replyTo.current(message),
      showMessage: mark
    }),
    [chatId, copy, decide, mark, navigate, onDecideFailed, openPart, openTask, openWait, proposal, toggle]
  )

  // ---- the context every row reads ----
  const names = useMemo(() => ({ agents: data.agents, accounts: data.accounts, models: data.models }), [data.agents, data.accounts, data.models])
  const value: ChatCtxValue = {
    chatId, chat, record, agents: data.agents, chats: data.chats, models: data.models, accounts: data.accounts, memories: data.memories, works, waits, stopping, waitOpen, names,
    me: panelsData.kind === "ready" ? panelsData.data.me : undefined,
    people: panelsData.kind === "ready" ? panelsData.data.people : none,
    projects: panelsData.kind === "ready" ? panelsData.data.projects : none,
    busy, beside: artifact?.artifactId, deciding, open, copied, marked, sending, undoErrors, drafts, actions
  }
  const env: MarkdownEnv = useMemo(
    () => ({
      people: new Map(data.agents.filter((a) => a.archivedAt === null).map((a) => [handleOf(a.name), { id: a.id, ...toneOf(data.agents, a.id) }])),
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

  const answers = followUpName(chat.messages, data.agents, memberIds) ?? lead?.name
  const hint = answers ? t("chat.replyTo", { name: answers }) : t("composer.placeholder")
  replyTo.current = (message) => {
    const author = message.role === "user" ? undefined : liveAgents.find((a) => a.id === message.agentId)
    const me = value.people.find((p) => p.id === value.me)?.name
    const who = message.role === "user" ? (foreignAuthor(message, record, value.me, value.people) ?? me) : agentName(data.agents, message.agentId)
    composer.current?.reply({ who, text: excerpt(message.text), call: author && author.name !== answers && memberIds.includes(author.id) ? handleOf(author.name) : undefined })
  }
  // What waits on you, by when it was asked: its card is in the row that asked (`key`), and the transcript goes to it.
  const asks: Ask[] = [
    ...chat.approvals.map((a) => ({ a, key: chat.lives.some((l) => l.turnId === a.turnId) ? a.turnId! : `request-${a.id}`, atEnd: true })),
    ...allApprovals.filter((a) => !folded.has(a.chatId) && handoffs.some((h) => h.id === a.chatId)).map((a) => ({ a, key: `handoff-${a.chatId}`, atEnd: false }))
  ]
    .sort((x, y) => x.a.createdAt - y.a.createdAt)
    .map(({ a, key, atEnd }) => ({ id: a.id, key, atEnd, face: toneOf(data.agents, a.agentId), label: isQuestion(a) ? t("question.label", { agent: agentName(data.agents, a.agentId) }) : t("chat.tray.asks", { agent: agentName(data.agents, a.agentId) }) }))
  const turns: ChangedTurn[] = chat.messages.flatMap((x) =>
    x.turnId && x.changes.length > 0 ? [{ turnId: x.turnId, agentId: x.agentId, agentName: agentName(data.agents, x.agentId), at: x.at, revertedAt: x.revertedAt, changes: x.changes.map((c) => ({ path: c.path, status: c.status, added: c.added, removed: c.removed })) }] : []
  )
  const panelData = panelsData.kind === "ready" ? panelsData.data : undefined
  // Who can be called here (spec 041): a channel's members, or its project's crew.
  const home = record?.projectId ? panelData?.projects.find((p) => p.id === record.projectId) : undefined
  const placed = record?.projectId ? projectCrew(record.projectId, home?.agentIds ?? [], data.agents, data.teams) : (record?.agentIds ?? [])
  const mentionAgents = data.agents.map((a) => ({ id: a.id, name: a.name, title: a.title, model: a.model, color: a.color ?? null, builtin: a.builtin ?? null, archivedAt: a.archivedAt, placed: placed.includes(a.id) }))
  const command = (name: "new" | "changes" | "terminal" | "set-up", argument?: string) => {
    if (name === "new") navigate("/")
    else if (name === "set-up") navigate(argument ? `/settings/providers/${argument}` : "/settings/providers")
    else setPanel({ open: true, request: { seq: ++seq.current, kind: "tab", tab: name } })
  }

  const shown = task === undefined ? undefined : requestTasks.find((x) => x.id === task || x.taskChatId === task)
  const part = shown && partOf(shown, { tasks: requestTasks, approvals: allApprovals, statuses, running })
  const result = shown?.taskChatId ? resultOf(chat.messages, shown.taskChatId) : undefined
  const toAnswer = answering === undefined ? undefined : allApprovals.find((a) => a.id === answering)
  const act = (id: string) => {
    if (!shown) return
    if (id === "chat") navigate(`/chat/${workChat(shown)}`)
    else void (id === "start" ? engine.tasks.start(shown.id) : engine.tasks.close(shown.id, id === "done" ? "done" : null)).catch(report("task"))
  }

  const sheet = (name: "people" | "processes") => (phone || name === "processes" ? { isOpen: fromMore === name, onOpenChange: (next: boolean) => setFromMore(next ? name : undefined) } : {})
  const processButton = panelData ? <ChatProcesses chatId={chatId} agentOf={(id) => toneOf(data.agents, id)} refreshKey={chat.status} onSeeAll={() => navigate("/settings/processes")} onCount={setProcesses} {...sheet("processes")} /> : null
  const peopleButton = panelData ? <MemberPicker chatId={chatId} ctx={panelData} onSession={(id) => setCrew(crew === id ? undefined : id)} {...sheet("people")} /> : null
  const memberNames = memberIds.flatMap((id) => data.agents.find((a) => a.id === id)?.name ?? [])
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/chats"))
  const onMore = (id: string) => {
    if (id === "find") return setFinding(true)
    if (id === "panels") return setPanel((p) => ({ ...p, open: true }))
    setTimeout(() => setFromMore(id as "people" | "processes")) // after the menu has closed and given focus back
  }

  // The request in hand that became several tasks: how far along it is, and the way to its card.
  const plan = works.filter((w) => !w.ended && w.total > 0).at(-1)
  const planLine = plan ? m("planAt", { title: plan.title, ready: plan.ready, total: plan.total }) : undefined
  const showPlan = () => plan && setReveal({ key: workKey(plan.id), nonce: ++nonce.current })
  const title = record ? chatTitle(record) : t("chat.untitled")
  const processItem = processes > 0 ? [{ id: "processes", label: t("processes.title"), icon: Server, trailing: processes }] : []
  /** The "…" of the header. The buttons it stands for stay mounted out of sight: their lists open beside it. */
  const moreMenu = (items: Parameters<typeof Menu>[0]["items"], hidden: ReactNode) => (
    <div className="relative phone:order-2!">
      <div className="sr-only">{hidden}</div>
      <Menu trigger={<IconButton icon={More} iconSize={20} label={t("mobile.chat.more")} />} items={items} onAction={onMore} />
    </div>
  )

  if (data.loaded && !record) return <p className={NOTE}>{m("chatMissing")}</p>

  return (
    <ChatProvider value={value}>
      <MarkdownProvider value={env}>
        <div className="chat-screen relative flex h-full min-h-0" data-embedded={embedded}>
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {embedded ? null : (
              <TopBar
                title={title}
                {...(phone
                  ? { sub: [home?.name, memberNames.length ? new Intl.ListFormat(locale()).format(memberNames) : undefined].filter(Boolean).join(" · ") || undefined, back: { label: t("nav.back"), onPress: goBack } }
                  : {
                      crumbs: (
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-baseline gap-2.5">
                            <h1 className="m-0 truncate text-lead leading-5 font-semibold tracking-[-0.01em] text-fg">{title}</h1>
                            {home ? <span className="max-w-56 flex-none truncate text-small text-fg-muted">{home.name}</span> : null}
                          </div>
                          {planLine ? (
                            <button type="button" className="relative flex max-w-full items-center gap-1 bg-transparent p-0 text-left text-small leading-5 text-fg-muted [font-family:inherit] hover:text-fg touch:after:absolute touch:after:-inset-y-3 touch:after:inset-x-0" onClick={showPlan}>
                              <span className="truncate">{planLine}</span>
                              <ChevronRight size={16} aria-hidden className="flex-none" />
                            </button>
                          ) : null}
                        </div>
                      )
                    })}
              >
                {phone ? (
                  <>
                    <IconButton icon={Search} iconSize={20} label={m("findLabel")} className="ml-auto phone:order-2!" onPress={() => setFinding(true)} />
                    {moreMenu([...(peopleButton ? [{ id: "people", label: m("people"), icon: People }] : []), { id: "panels", label: m("panels"), icon: PanelRight }, ...processItem], <>{processButton}{peopleButton}</>)}
                  </>
                ) : (
                  <>
                    <PinnedTabs
                      chatId={chatId}
                      edited={turns.length > 0}
                      panelOpen={panel.open}
                      onOpenTab={(tab) => setPanel({ open: true, request: { seq: ++seq.current, kind: "tab", tab } })}
                      onShowShell={(session) => setPanel({ open: true, request: { seq: ++seq.current, kind: "shell", session } })}
                      onClose={() => setPanel({ open: false, request: null })}
                    />
                    {peopleButton}
                    <IconButton icon={Search} label={m("findLabel")} onPress={() => setFinding(true)} />
                    {/* Nothing to list, no "…": the processes still count while hidden. */}
                    {processItem.length > 0 ? moreMenu(processItem, processButton) : <div className="hidden">{processButton}</div>}
                    {/* Open, the panel has its own button to close. */}
                    {!panel.open && <IconButton icon={PanelRight} label={t("workspace.openPanel")} onPress={() => setPanel((p) => ({ ...p, open: true }))} />}
                  </>
                )}
              </TopBar>
            )}
            {phone && planLine && !embedded ? (
              <button type="button" className="flex min-h-11 flex-none items-center gap-2 border-0 border-b border-solid border-border bg-transparent px-5 text-left text-small text-fg-muted [font-family:inherit] active:bg-hover" onClick={showPlan}>
                <span className="min-w-0 flex-1 truncate">{planLine}</span>
                <ChevronRight size={16} aria-hidden className="flex-none" />
              </button>
            ) : null}
            {finding ? <FindBar messages={chat.messages} onMatch={(i) => { const id = i === undefined ? undefined : chat.messages[i]?.id; if (id) mark(id) }} onClose={() => (setFinding(false), setMarked(undefined))} /> : null}
            {failure ? <p className={cx(NOTE, TONE.danger)} role="alert">{failure}</p> : null}
            {record?.parentId && !embedded ? (
              <div className="flex min-h-(--control-h-xs) items-center gap-2 border-b border-border px-4 py-1 text-small text-fg-muted">
                <span className="min-w-0 flex-1 truncate">{t("task.origin", { title: origin ? taskName(chatTitle(origin)) : "" })}</span>
                <Button variant="ghost" size="sm" onPress={() => navigate(`/chat/${record.parentId}`)}>{t("task.openOrigin")}</Button>
              </div>
            ) : null}
            <Transcript key={chatId} chatId={chatId} rows={rows} loaded={chat.ready} reveal={reveal && { ...reveal, key: rowOf(reveal.key) }} label={m("transcript")} marks={marks} asks={asks} works={[...works.filter((w) => !w.ended), ...waits.filter((w) => w.state === "running")].map((w) => w.id)} onWorksHidden={seeWorks} onLoadOlder={chat.hasOlder ? loadOlder : undefined} />
            <div data-testid="chat-bottom" className="mx-auto flex w-full max-w-(--chat-w) flex-col gap-2 px-6 pb-(--inset-card) phone:px-3">
              {record?.resumeAt ? <ResumeNotice at={record.resumeAt} onCancel={() => void engine.chats.patch(chatId, { resumeAt: null }).catch(report("resume"))} /> : null}
              <Waits />
              <WorkLine hidden={hiddenWorks} onShow={(id) => setReveal({ key: workKey(id), nonce: ++nonce.current })} />
              {refused ? <p className={cx(NOTE, "text-small leading-small", TONE.muted)} role="status">{t(refused)}</p> : null}
              {record ? <Copies chatId={chatId} copies={shownCopies(record.agentWorktrees, engine.chats.logic.workingAgents(chat.status), (id) => agentName(data.agents, id))} /> : null}
              {record ? (
                <ComposerExtrasProvider value={{ bar, artifact }}>
                  <Composer
                    ref={composer}
                    chat={{ id: record.id, agentIds: record.agentIds, projectId: record.projectId, model: record.model, modelPinned: record.modelPinned, accountId: record.accountId, effort: record.effort }}
                    agents={mentionAgents}
                    teams={data.teams}
                    skills={data.memories}
                    busy={busy}
                    ready={chat.ready || failure !== undefined} // a failed stream must not hold the person's own messages
                    waitsOnCard={waitsOnCard(chat)}
                    repliesAhead={Math.max(chat.pending, chat.lives.length)}
                    runningModel={chat.lives[0]?.model}
                    placeholder={hint}
                    hasFolder={panelData?.folder != null}
                    onCommand={command}
                    needsAgent={orphaned}
                    onChatChanged={() => void 0}
                    answerer={(data.agents.find((a) => a.name === answers) ?? lead)?.id}
                    replyStops={chat.lives.length === 1 && chat.pending <= 1}
                    context={() => <ContextMeter usage={usage.usage} reload={usage.reload} onCompact={compact} onNewChat={() => navigate("/")} />}
                  />
                </ComposerExtrasProvider>
              ) : null}
            </div>
          </div>
          {embedded ? null : <Presence show={panel.open} keep><Panels chatId={chatId} turns={turns} workingAgentId={chat.lives[0]?.agentId ?? null} onAddToChat={(text) => composer.current?.append(text)} onClose={() => setPanel({ open: false, request: null })} request={panel.request} /></Presence>}
          <Presence show={task !== undefined && !embedded}>
            {part ? (
              <TaskDrawer
                key={part.task.id}
                task={part.task}
                state={stateOf(part.task, allApprovals, statuses, running)}
                crew={{ agents: data.agents, statuses, running }}
                subs={part.subs}
                result={result ? (
                  <div className="flex flex-col gap-1.5 text-body-sm wrap-anywhere">
                    <Markdown text={result.text} />
                    {result.evidence ? <p className="m-0 text-small text-fg-muted">{result.evidence}</p> : null}
                  </div>
                ) : null}
                mark={part.approval ? <AnswerButton approval={part.approval} about={part.task.title} onPress={() => setAnswering(part.approval!.id)} /> : <span className="flex max-w-3/5 min-w-0 text-small text-fg-muted" role={part.wait ? undefined : "status"}><PartState part={part} /></span>}
                onAction={(_task, id) => act(id)}
                onOpen={openTask}
                onClose={() => setTask(undefined)}
              />
            ) : task ? <TaskPanel id={task} onClose={() => setTask(undefined)} /> : null}
          </Presence>
          <Presence show={waitOpen !== undefined}>
            {waitOpen && <WaitDrawer key={waitOpen} chatId={chatId} id={waitOpen} agents={data.agents} onClose={() => setWaitOpen(undefined)} className={embedded ? "absolute inset-0 z-5 min-w-full" : BESIDE} />}
          </Presence>
          <Presence show={crew !== undefined && !embedded}>
            {crew && <CrewDrawer
              agentId={crew}
              now={Date.now()}
              onClose={() => setCrew(undefined)}
              onLead={() => {
                const a = data.agents.find((x) => x.id === crew)
                if (a) setTeam([crew, ...memberIds.filter((id) => id !== crew)], a.model)
              }}
              onRemove={() => (setTeam(memberIds.filter((id) => id !== crew)), setCrew(undefined))}
            />}
          </Presence>
        </div>
        {artifactOpen ? (
          <Suspense fallback={null}>
            <ArtifactDialog key={artifactOpen} id={artifactOpen} onClose={() => setArtifactOpen(undefined)} />
          </Suspense>
        ) : null}
        {toAnswer ? <AnswerDialog approval={toAnswer} about={requestTasks.find((x) => x.taskChatId === toAnswer.chatId)?.title ?? ""} onClose={() => setAnswering(undefined)} /> : null}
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
  const state = useTaskState(id)
  return (
    <SidePanel className="w-120 bg-canvas" aria-label={t("task.panel", { title: record ? chatTitle(record) : "" })}>
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <AgentFace name={tone.name} color={tone.color} position={tone.position} size={22} />
        <div className="min-w-0 flex-1">
          <strong className="block truncate">{record ? chatTitle(record) : ""}</strong>
          {state ? <span className={cx("block truncate text-small", TASK_STATE_TONE[state])} role="status">{t(`tasks.state.${state}`)}</span> : null}
        </div>
        <Button variant="ghost" size="sm" onPress={() => navigate(`/chat/${id}`)}>{t("task.openFull")}</Button>
        <IconButton icon={Close} label={t("task.close")} onPress={onClose} />
      </header>
      <div className="min-h-0 flex-1">
        <ChatScreen key={id} chatId={id} embedded />
      </div>
    </SidePanel>
  )
}

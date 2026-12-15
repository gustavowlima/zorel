// Home (GPUI screens/home.rs and home/*): the greeting, the box that starts a chat, then what needs you, what works now
// and the brief since the last one, or "Start here" when there is nothing. With `?project=<id>` it is that project's new
// chat: its crew answers and the feed is the project's; `?agent=<id>` starts with that agent (its project, it answers).
// The box is the chat slice's `MessageBox`; the chat is made on send, then the files go up, then the message.
import { formatAge, formatTime, locale, t } from "@zorel/i18n"
import { AgentFace, Button, Card, Select, Spinner, cx } from "@zorel/ui"
import { ChevronRight, ErrorIcon, Clock, DocumentIcon, Calendar, Mail, Search } from "@zorel/icons"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { agentName, chatTitle, statusLabel } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { briefRows, feedIn, opensRunPage, unreadDot } from "../../shell/rules"
import { MessageBox, type Draft, type MessageBoxHandle } from "../chat/composer"
import type { MenuOption, Trigger } from "../chat/composer/rules"
import { people, skillScopes, skills } from "../chat/composer/sources"
import { uploadFile } from "../chat/composer/upload"
import { ModelPicker, choiceOfAgent, defaultChoice, type ModelChoice } from "../chat/model-picker"
import { prefsGreeting } from "./greeting"
import { useShell } from "../../shell/store"
import { TopBar } from "../../shell/top-bar"
import type { Agent, Routine, RoutineRun, Today } from "../../shell/types"
import { due } from "./activity"
import { callable } from "../../shell/crew"
import { shownOf } from "../../artifacts/shared/shown-title"
import { CustomizeHome } from "./customize"
import { type Block, visible } from "./layout"
import { askFirst, resumable, upcomingMeeting } from "./resume"
import { usePrefs } from "../../shell/prefs"
import { crewOf, joining, membersOf, nobody, placeOf, singleOf } from "./scope"
import "./home.css"

const COL = "w-full max-w-(--page-w)"

const IDEAS = [
  { key: "home.start.summarize", icon: DocumentIcon },
  { key: "home.start.message", icon: Mail },
  { key: "home.start.research", icon: Search }
] as const

type Idea = { id: string; label: string; icon: ReactNode; text: string }

const NO_PROJECT = "none"
// Blocks that sit two to a row; the rest take the full width.
const HALF = new Set<Block>(["working", "brief", "tasks", "artifacts"])

function nextRoutine(routines: readonly Routine[]): Routine | undefined {
  return routines.filter((r) => r.enabled && r.nextRunAt !== null).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
}

export default function Home() {
  const shell = useShell()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const agentParam = params.get("agent")
  const asked = params.get("project")
  const project = shell.projects.find((p) => p.id === asked) ? asked : null
  const { home } = usePrefs()
  const preferred = shell.agents.some((a) => a.id === home.agent) ? home.agent : null
  const [chosen, setChosen] = useState<string | null>(agentParam ?? preferred)
  const [picked, setPicked] = useState<ModelChoice | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<MessageBoxHandle>(null)
  const draftChat = useRef<string | undefined>(undefined) // a chat made but not sent to yet: a retry goes on in it
  const lastPing = useRef<number | undefined>(undefined)

  // `?draft` (the first run's "Start"): the person's own words wait in the box, unsent, and the address forgets them.
  const draftParam = params.get("draft")
  useEffect(() => {
    if (draftParam === null) return
    box.current?.setDraft({ text: draftParam, files: [] })
    setParams((p) => (p.delete("draft"), p), { replace: true })
  }, [draftParam, setParams])

  // Another place or another asked agent: a fresh scope.
  useEffect(() => {
    setChosen(agentParam ?? preferred)
    setPicked(null)
    draftChat.current = undefined
  }, [project, agentParam, preferred])

  // The person's usual project opens once, when Home is reached bare; choosing "No project" afterwards stays.
  const startedIn = useRef(false)
  useEffect(() => {
    if (startedIn.current || !shell.loaded) return
    startedIn.current = true
    if (params.size === 0 && shell.projects.some((p) => p.id === home.project)) setParams({ project: home.project }, { replace: true })
  }, [shell.loaded, shell.projects, home.project, params, setParams])

  // The person is here: now, and on each focus.
  useEffect(() => {
    const ping = () => {
      if (!due(lastPing.current, Date.now())) return
      lastPing.current = Date.now()
      engine.workspaces.activity().catch((e: unknown) => console.warn("activity", e))
    }
    ping()
    window.addEventListener("focus", ping)
    return () => window.removeEventListener("focus", ping)
  }, [])

  const today = useResource(() => engine.workspaces.today(), ["routines"])
  const routines = useResource(() => engine.workspaces.routines(), ["routines"])
  // A later failure keeps what was shown: only a first read that failed says so.
  const lastToday = useRef<Today | undefined>(undefined)
  if (today.state.kind === "ready") lastToday.current = today.state.data
  const brief = lastToday.current ?? undefined

  const lists = { agents: shell.agents, teams: shell.teams, chats: shell.chats, projects: shell.projects }
  const members = membersOf(lists, project, chosen)
  const place = placeOf(lists, project)
  const callableNow = callable(shell.agents, place)
  const crew = crewOf(lists, project)
  const inProject = (chatProject: string | null) => project === null || chatProject === project
  const needs = shell.needsYou.filter((a) => inProject(shell.chats.find((c) => c.id === a.chatId)?.projectId ?? null))
  const working = shell.chats
    .filter((c) => shell.statuses.get(c.id)?.state === "running" && inProject(c.projectId))
    .sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
  const nextRun = routines.state.kind === "ready" ? nextRoutine(routines.state.data) : undefined

  const feed = feedIn(project === null ? "all" : "project", {
    listsLoaded: shell.loaded,
    waiting: needs.length,
    working: working.length,
    brief: brief ? { kind: "rows", count: briefRows(brief.needs.length, brief.found.length, brief.quiet, nextRun !== undefined) } : today.state.kind === "failed" ? { kind: "failed" } : { kind: "loading" }
  })

  const memories = useResource(() => engine.chats.memories())
  const sources = useCallback(
    (trigger: Trigger): MenuOption[] => {
      if (trigger === "mention") return people(shell.agents.map((a) => ({ ...a, placed: place === null || place.includes(a.id) })), shell.teams, project, undefined)
      if (trigger === "skill") return skills(memories.state.kind === "ready" ? memories.state.data : [], skillScopes(project, members.map((a) => a.id)))
      return []
    },
    [shell.agents, shell.teams, project, memories.state, members]
  )
  // An empty reason still blocks Send but shows no line: the "Who" picker beside the box already says who can answer.
  const blocked = (text: string) => (nobody(lists, project, chosen, text) ? "" : null)
  // The model of the new chat: the person's pick, else Automatic (each agent with its own); the lead's, or the first named's.
  const choiceFor = (named: readonly string[]): ModelChoice => {
    if (picked) return picked
    const lead = members[0] ?? shell.agents.find((a) => a.id === named[0])
    return lead ? { ...choiceOfAgent(lead), pinned: false } : defaultChoice()
  }

  const submit = (draft: Draft) => {
    const { members: ids, named } = joining(lists, project, chosen, draft.text)
    const agentIds = [...ids, ...named]
    if (agentIds.length === 0) return box.current?.restore(draft, t("home.nobody"))
    const choice = choiceFor(named)
    setBusy(true)
    const existing = draftChat.current
    void (async () => {
      let id: string
      if (existing) {
        id = existing
        if (named.length > 0) await engine.workspaces.setChatAgents(id, agentIds).catch(() => Promise.reject(new Error(t("chat.addFailed"))))
      } else {
        id = (await engine.workspaces.createChat({ projectId: project, model: choice.model, accountId: choice.accountId, effort: choice.effort, agentIds, modelPinned: choice.pinned }).catch(() => Promise.reject(new Error(t("chat.sendFailed"))))).id
        draftChat.current = id
      }
      const attachmentIds: string[] = []
      for (const file of draft.files) {
        attachmentIds.push(await uploadFile(id, file).catch((e: unknown) => (console.error("upload:", e), Promise.reject(new Error(t("composer.uploadFailed", { name: file.name }))))))
      }
      await engine.composer.send({ chatId: id, clientId: crypto.randomUUID(), text: draft.text, attachmentIds }).catch((e: unknown) => (console.error("send:", e), Promise.reject(new Error(t("chat.sendFailed")))))
      return id
    })().then(
      (id) => {
        draftChat.current = undefined
        shell.reloadChats()
        navigate(paths.chat(id))
      },
      (e: Error) => {
        // The message and the files are back in the box.
        setBusy(false)
        box.current?.restore(draft, e.message)
      }
    )
  }

  const greeting = prefsGreeting(new Date())
  const [customizing, setCustomizing] = useState(false)
  const agenda = useResource(() => engine.agenda.list(Date.now(), Date.now() + 2 * 86_400_000))
  const meeting = agenda.state.kind === "ready" ? upcomingMeeting(agenda.state.data.items, Date.now()) : undefined
  const ideas = ideasFor(shell.agents, shell.chats, meeting)
  // With nothing else to show the start block stays, whatever was hidden: an empty Home is no Home.
  const blocks = feed.kind === "start" ? (["tasks", "artifacts", "resume", "start"] as Block[]) : visible(home.order, home.hidden)
  const again = project === null ? resumable(shell.chats, shell.statuses) : []
  return (
    <div className="flex flex-col items-center px-6 py-10 data-[first]:pt-24" data-first={feed.kind === "start" || undefined}>
      <TopBar title={t("nav.homeScreen")} />
      <div className={cx(COL, "flex flex-col")}>
        <header className="mb-4 flex flex-col gap-2">
          {project === null && (
            <div className="flex items-center gap-3.5 text-body-xs text-fg-muted">
              <span className="min-w-0 flex-1">{greeting}</span>
              {shell.loaded && <Summary needs={needs.length} working={working.length} next={nextRun?.nextRunAt ?? undefined} />}
            </div>
          )}
          <h2 className="m-0 text-display leading-display font-bold tracking-tight">{t("home.title")}</h2>
        </header>
        <div className="flex flex-col gap-3 [&_.zr-field-label]:sr-only">
          <div className="hm-chips flex flex-wrap items-center gap-2">
            <Select
              label={t("home.project")}
              value={project ?? NO_PROJECT}
              onChange={(id) => setParams(id === NO_PROJECT ? {} : { project: id })}
              options={[{ id: NO_PROJECT, label: t("home.noProject") }, ...shell.projects.map((p) => ({ id: p.id, label: p.name }))]}
            />
            <Who crew={crew} callable={callableNow} single={singleOf(lists, project, chosen)} onPick={setChosen} />
            <ModelPicker value={choiceFor([])} onChange={setPicked} automatic above={false} onSetUp={(provider) => navigate(`/settings/providers?provider=${provider}`)} />
          </div>
          <MessageBox
            ref={box}
            large
            autoFocus
            placeholder={t("home.placeholder")}
            sources={sources}
            blocked={blocked}
            onSubmit={submit}
          />
          {busy && <Spinner label={t("common.loading")} />}
        </div>
      </div>
      <div className={cx(COL, "grid grid-cols-2 gap-x-3.5 gap-y-5.5 mt-6.5 data-[start]:mt-4.5 max-[640px]:grid-cols-1 *:min-w-0")} data-start={feed.kind === "start" || undefined}>
        {blocks.map((id) => {
          const shown = feed.kind === "sections" ? feed.sections.find(([section]) => section === id)?.[1] : undefined
          const pair = feed.kind === "sections" && feed.sections.some(([s]) => s === "working") && feed.sections.some(([s]) => s === "brief")
          // Working and the brief share a row when both are there; everything else has the full width.
          const wide = HALF.has(id) ? (id === "working" || id === "brief") && !pair : true
          const body: Record<Block, () => ReactNode> = {
            tasks: () => project === null && <TasksPanel tasks={shell.tasks} agents={shell.agents} />,
            artifacts: () => project === null && <ArtifactsPanel />,
            needsYou: () => shown && <NeedsYou shown={shown} approvals={needs} />,
            working: () => shown && <Working shown={shown} chats={working} />,
            brief: () => shown && <Brief shown={shown} today={brief} routines={routines.state.kind === "ready" ? routines.state.data : []} nextRun={nextRun} onRetry={today.reload} />,
            resume: () => again.length > 0 && <Resume chats={again} />,
            start: () => project === null && <StartHere ideas={ideas} onIdea={(text) => box.current?.setDraft({ text, files: [] })} />
          }
          const content = body[id]()
          return content ? <div key={id} className={wide ? "col-span-full" : undefined}>{content}</div> : null
        })}
      </div>
      <Button variant="link" className="mt-6" onPress={() => setCustomizing(true)}>{t("home.customize.open")}</Button>
      <CustomizeHome isOpen={customizing} onClose={() => setCustomizing(false)} />
    </div>
  )
}

/** Who answers: the crew's faces (a project with a crew), or a picker of the agents that can be called. */
function Who({ crew, callable, single, onPick }: { crew: readonly Agent[]; callable: readonly Agent[]; single: Agent | undefined; onPick: (id: string) => void }) {
  if (crew.length > 0) {
    return (
      <span className="inline-flex h-(--control-h-xs) items-center gap-1.5 rounded-full bg-control pr-2.5 pl-1 text-small font-medium">
        {crew.slice(0, 3).map((a, i) => <AgentFace key={a.id} name={a.name} color={a.color} position={i} size={20} />)}
        <span>{crew.length === 1 ? t("home.answers", { name: crew[0]!.name }) : t("home.crew", { count: crew.length })}</span>
      </span>
    )
  }
  if (callable.length === 0) return null
  return <Select label={t("home.whoAnswers")} value={single?.id ?? null} onChange={onPick} options={callable.map((a) => ({ id: a.id, label: a.name }))} placeholder={t("home.addAgents")} />
}

/** Beside the greeting: how many wait on you and how many work, each a dot and a link; nothing when both are zero. */
const BADGE_TONE = { warning: "bg-warning", accent: "bg-accent" } as const

function Summary({ needs, working, next }: { needs: number; working: number; next?: number }) {
  const navigate = useNavigate()
  const badge = (n: number, label: string, to: string, tone: "warning" | "accent") =>
    n > 0 && (
      <button type="button" className="inline-flex cursor-default items-center gap-1.5 border-0 bg-transparent p-0 font-[inherit] leading-[inherit] text-body-xs text-fg-secondary hover:text-fg" onClick={() => navigate(to)}>
        <i className={cx("size-1.75 rounded-full", BADGE_TONE[tone])} data-tone={tone} aria-hidden />
        {n} {label.charAt(0).toLocaleLowerCase() + label.slice(1)}
      </button>
    )
  return (
    <>
      {badge(needs, t("home.sum.pending"), paths.inbox, "warning")}
      {badge(working, t("home.sum.working"), paths.agents, "accent")}
      {next !== undefined && (
        <button type="button" className="inline-flex cursor-default items-center gap-1.5 border-0 bg-transparent p-0 font-[inherit] leading-[inherit] text-body-xs text-fg-muted hover:text-fg" onClick={() => navigate("/routines")}>
          <Clock size={14} aria-hidden />
          {t("home.sum.next", { time: formatTime(next) })}
        </button>
      )}
    </>
  )
}

const MUTED_NUM = "text-small text-fg-muted tabular-nums"

function Section({ title, count, aside, children }: { title: string; count?: number; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex min-h-5 items-baseline gap-2 px-1">
        <h2 className="m-0 text-body-xs font-semibold text-fg-secondary">{title}</h2>
        {count !== undefined && <span className={MUTED_NUM}>{count}</span>}
        <span className="flex-1" />
        {aside}
      </div>
      {children}
    </section>
  )
}

const Skeleton = ({ rows }: { rows: number }) => (
  <div className="hm-skeleton flex flex-col gap-2 *:block *:h-14 *:rounded-card *:bg-surface" aria-busy="true">
    {/* biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder rows with no data. */}
    {Array.from({ length: rows }, (_, i) => <span key={i} />)}
  </div>
)

type RowSize = "row" | "task" | "brief"

// One lookup per size: the box, the title and the detail line. A button row of a list; the hairline between rows is the list's.
const ROW_BOX: Record<RowSize, string> = {
  row: "gap-3 min-h-16 px-4 py-3",
  task: "gap-3 min-h-(--row-h) px-3.5 py-2.5",
  brief: "gap-2.5 min-h-11 px-3.5 py-2 text-body-xs text-fg-secondary"
}
const ROW_TITLE: Record<RowSize, string> = {
  row: "text-body leading-5 font-semibold",
  task: "text-body-sm leading-5 font-medium",
  brief: ""
}
const ROW_DETAIL: Record<RowSize, string> = { row: "text-small leading-small", task: "text-small-sm leading-label", brief: "" }
const ROW_BASE = "flex w-full cursor-default items-center border-0 bg-transparent text-left font-[inherit] transition-colors duration-(--dur-fast) enabled:hover:bg-hover motion-reduce:transition-none"

/** A divided list on one card: rows sit edge to edge, a hairline between them starting `inset` in from the left. */
const LIST_INSET: Record<RowSize, string> = {
  row: "*:not-first:before:left-15 *:not-first:before:right-4",
  task: "*:not-first:before:left-13.5 *:not-first:before:right-3.5",
  brief: "*:not-first:before:left-9.5 *:not-first:before:right-3.5"
}
// p-0!: the Card's own padding is unlayered legacy css until @zorel/ui moves to utilities.
function RowList({ size, className, children }: { size: RowSize; className?: string; children: ReactNode }) {
  return (
    <Card className={cx("flex flex-col overflow-hidden p-0! *:relative *:not-first:before:absolute *:not-first:before:top-0 *:not-first:before:h-px *:not-first:before:bg-border *:not-first:before:content-['']", LIST_INSET[size], className)}>
      {children}
    </Card>
  )
}

function Row({ size = "row", icon, title, detail, tone, onPress, trailing }: { size?: "row" | "task"; icon?: ReactNode; title: string; detail?: string; tone?: "waiting"; onPress?: () => void; trailing?: ReactNode }) {
  return (
    <button type="button" className={cx(ROW_BASE, ROW_BOX[size], "[&>svg]:shrink-0 [&>svg]:text-fg-dim")} onClick={onPress} disabled={!onPress}>
      {icon}
      <RowText className={size === "task" ? "gap-0" : undefined}>
        <span className={cx(ROW_TITLE[size], TRUNCATE)}>{title}</span>
        {detail && <span className={cx(ROW_DETAIL[size], "text-fg-muted", TRUNCATE, tone === "waiting" && "text-warning")}>{detail}</span>}
      </RowText>
      {trailing}
    </button>
  )
}

const TRUNCATE = "overflow-hidden text-ellipsis whitespace-nowrap"
const RowText = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cx("flex min-w-0 flex-1 flex-col gap-0.5", className)}>{children}</span>

/** A block with nothing in it yet: one muted line in the place the rows will be. */
const Empty = ({ text }: { text: string }) => <p className="m-0 rounded-card border border-dashed border-border px-4 py-5 text-small text-fg-muted">{text}</p>

/** The open tasks, the latest first: who has each and for how long. */
function TasksPanel({ tasks, agents }: { tasks: ReturnType<typeof useShell>["tasks"]; agents: readonly Agent[] }) {
  const navigate = useNavigate()
  const latest = [...tasks].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  return (
    <Section title={t("home.tasks.title")} count={tasks.length || undefined} aside={tasks.length > 0 ? <Button variant="link" onPress={() => navigate("/tasks")}>{t("home.seeAll", { count: tasks.length })}</Button> : undefined}>
      {latest.length === 0 ? <Empty text={t("home.tasks.none")} /> : <RowList size="task">
        {latest.map((task) => (
          <Row key={task.id} size="task" title={task.title} detail={`${agentName(agents, task.agentId)} · ${formatAge(task.createdAt)}`} onPress={() => navigate(paths.chat(task.taskChatId ?? task.chatId))} trailing={<ChevronRight size={16} aria-hidden />} />
        ))}
      </RowList>}
    </Section>
  )
}

/** The artifacts touched last, three of them. */
function ArtifactsPanel() {
  const navigate = useNavigate()
  const recent = useResource(() => engine.artifacts.list({ trashed: false, limit: 3 }), ["artifacts"])
  if (recent.state.kind === "loading") return <Section title={t("home.artifacts.title")}><Skeleton rows={2} /></Section>
  const items = recent.state.kind === "ready" ? recent.state.data.slice(0, 3) : []
  return (
    <Section title={t("home.artifacts.title")} aside={items.length > 0 ? <Button variant="link" onPress={() => navigate("/artifacts")}>{t("home.artifacts.all")}</Button> : undefined}>
      {items.length === 0 ? <Empty text={t("home.artifacts.none")} /> : <RowList size="task">
        {items.map((a) => (
          <Row key={a.id} size="task" title={shownOf(a)} detail={formatAge(a.updatedAt)} onPress={() => navigate(`/artifacts/${a.id}`)} trailing={<ChevronRight size={16} aria-hidden />} />
        ))}
      </RowList>}
    </Section>
  )
}

/** The last chats to go back to, one tap each, under the box. */
function Resume({ chats }: { chats: readonly ReturnType<typeof useShell>["chats"][number][] }) {
  const navigate = useNavigate()
  return (
    <div className={cx(COL, "mt-6.5")}>
      <Section title={t("home.resume")}>
        <RowList size="task">
          {chats.map((c) => (
            <Row key={c.id} size="task" title={chatTitle(c)} detail={formatAge(c.lastAt ?? c.createdAt)} onPress={() => navigate(paths.chat(c.id))} trailing={<ChevronRight size={16} aria-hidden />} />
          ))}
        </RowList>
      </Section>
    </div>
  )
}

function NeedsYou({ shown, approvals }: { shown: "loading" | "failed" | "rows"; approvals: ReturnType<typeof useShell>["needsYou"] }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  if (shown !== "rows") return <Section title={t("home.needsYou")}><Skeleton rows={2} /></Section>
  return (
    <Section title={t("home.needsYou")} count={approvals.length} aside={<Button variant="link" onPress={() => navigate(paths.inbox)}>{t("home.seeAll", { count: approvals.length })}</Button>}>
      <RowList size="row">
        {approvals.slice(0, 3).map((a) => {
          const i = agents.findIndex((g) => g.id === a.agentId)
          return (
            <Row key={a.id} icon={<AgentFace name={agentName(agents, a.agentId)} color={agents[i]?.color} position={Math.max(i, 0)} size={28} />} title={a.summary} detail={`${agentName(agents, a.agentId)} · ${formatAge(a.createdAt)}`} onPress={() => navigate(paths.inbox)} trailing={<ChevronRight size={16} aria-hidden />} />
          )
        })}
      </RowList>
    </Section>
  )
}

function Working({ shown, chats }: { shown: "loading" | "failed" | "rows"; chats: ReturnType<typeof useShell>["chats"] }) {
  const { agents, statuses } = useShell()
  const navigate = useNavigate()
  if (shown !== "rows") return <Section title={t("home.workingNow")}><Skeleton rows={1} /></Section>
  return (
    <Section title={t("home.workingNow")} count={chats.length}>
      <RowList size="task" className="max-h-[40vh] overflow-y-auto">
        {chats.map((c) => {
          const lead = agents.findIndex((a) => a.id === c.agentIds[0])
          const status = statuses.get(c.id)
          return (
            <Row key={c.id} size="task" icon={lead >= 0 ? <AgentFace name={agents[lead]!.name} color={agents[lead]!.color} position={lead} size={28} working={status?.state === "running"} /> : <Spinner label={t("common.loading")} />} title={chatTitle(c)} detail={status ? statusLabel(status, agents) : undefined} onPress={() => navigate(paths.chat(c.id))} trailing={<i className="mr-1 size-1.75 shrink-0 rounded-full bg-accent-text ring-3 ring-accent-soft" aria-hidden />} />
          )
        })}
      </RowList>
    </Section>
  )
}

const BRIEF_ROW = cx(ROW_BASE, ROW_BOX.brief)
const BRIEF_TEXT = "min-w-0 flex-1"
const DOT = "mx-1.25 size-2 shrink-0 rounded-full bg-fg-dim data-[tone=muted]:bg-accent data-[tone=waiting]:bg-warning"

function Brief({ shown, today, routines, nextRun, onRetry }: { shown: "loading" | "failed" | "rows"; today: Today | undefined; routines: readonly Routine[]; nextRun: Routine | undefined; onRetry: () => void }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  if (shown === "failed") {
    return (
      <Section title={t("home.today")}>
        <div role="alert" className="flex items-center gap-3 rounded-card border border-border bg-surface px-4 py-3 text-body-xs text-fg-secondary">
          <span className="inline-flex size-7.5 flex-none items-center justify-center rounded-full bg-wait-soft text-warning"><ErrorIcon size={16} aria-hidden /></span>
          <span className="flex-1 text-fg">{t("home.todayFailed")}</span>
          <Button size="sm" onPress={onRetry}>{t("common.retry")}</Button>
        </div>
      </Section>
    )
  }
  if (shown === "loading" || !today) return <Section title={t("home.today")}><Skeleton rows={2} /></Section>
  const open = (run: RoutineRun, routine: Routine | undefined) => {
    if (unreadDot(run)) engine.workspaces.markRunsRead([run.id]).then(onRetry, (e: unknown) => console.warn("today/read: the run didn't stay read", e))
    if (opensRunPage(run) && routine) navigate(`/routines/${routine.id}/runs/${run.id}`)
    else if (routine) navigate(paths.chat(routine.chatId))
  }
  return (
    <Section title={t("home.today")} aside={<span className={MUTED_NUM}>{t("home.todaySince", { time: formatTime(today.from) })}</span>}>
      <RowList size="brief">
        {[...today.needs, ...today.found].map((run) => {
          const routine = routines.find((r) => r.id === run.routineId)
          const dot = unreadDot(run)
          return (
            <button key={run.id} type="button" className={BRIEF_ROW} onClick={routine ? () => open(run, routine) : undefined} disabled={!routine}>
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only together with role="img" (an unread dot); otherwise the dot is aria-hidden. */}
              <i className={DOT} data-tone={dot || undefined} role={dot ? "img" : undefined} aria-label={dot ? t("notifications.unread") : undefined} aria-hidden={dot ? undefined : true} />
              <span className={BRIEF_TEXT}>
                {routine && <b className="font-medium text-fg">{routine.name}</b>} {run.summary || t("routines.runs.outcome.something")}
              </span>
            </button>
          )
        })}
        {today.quiet > 0 && (
          <button type="button" className={BRIEF_ROW} onClick={() => navigate("/routines")}>
            <i className={DOT} data-tone="quiet" aria-hidden />
            <span className={BRIEF_TEXT}>{t("today.quiet", { count: today.quiet })}</span>
          </button>
        )}
        {nextRun && (
          <button type="button" className={cx(BRIEF_ROW, "text-fg-muted [&>svg]:mx-px [&>svg]:shrink-0")} onClick={() => navigate("/routines")}>
            <Clock size={16} aria-hidden />
            <span className={BRIEF_TEXT}>{t("home.nextRun", { name: nextRun.name, time: formatTime(nextRun.nextRunAt!) })}</span>
          </button>
        )}
      </RowList>
    </Section>
  )
}

/** The one-tap starts: the first agents of the team to ask by name, then the general ideas. */
function ideasFor(agents: readonly Agent[], chats: ReturnType<typeof useShell>["chats"], meeting?: { title: string; start: number }): Idea[] {
  const asks = askFirst(agents, chats).map((a) => ({ id: `ask-${a.id}`, label: t("home.start.askAgent", { name: a.name }), icon: <AgentFace name={a.name} color={a.color} position={0} size={16} />, text: `@${a.name} ` }))
  const general = IDEAS.map(({ key, icon: Icon }) => ({ id: key, label: t(key), icon: <Icon size={16} aria-hidden />, text: t(key) }))
  const when = meeting ? `${new Intl.DateTimeFormat(locale(), { weekday: "long", hour: "numeric", minute: "2-digit" }).format(meeting.start)}` : ""
  const agenda = meeting ? [{ id: "meeting", label: t("home.start.agenda", { title: meeting.title }), icon: <Calendar size={16} aria-hidden />, text: t("home.start.agendaText", { title: meeting.title, when }) }] : []
  return [...agenda, ...asks, ...general]
}

function StartHere({ ideas, onIdea, wide }: { ideas: readonly Idea[]; onIdea: (text: string) => void; wide?: boolean }) {
  return (
    <Card className={cx("flex flex-col gap-3 px-6! py-5!", wide && "col-span-full")}>
      <div className="flex items-center gap-3">
        <AgentFace name={t("app.name")} position={0} size={34} />
        <RowText>
          <span className="text-lead font-semibold">{t("home.start.title")}</span>
          <span className="text-body-sm leading-small text-fg-muted">{t("home.start.hint")}</span>
        </RowText>
      </div>
      <div className="flex flex-wrap gap-2">
        {ideas.map((idea) => (
          <Button key={idea.id} size="xs" onPress={() => onIdea(idea.text)}>
            {idea.icon} {idea.label}
          </Button>
        ))}
      </div>
      <span className="text-small text-fg-muted">{t("home.start.team")}</span>
    </Card>
  )
}


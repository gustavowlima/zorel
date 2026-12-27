// Home: who answers (their face), the question, the box that starts a chat with its pickers under it and a few ideas; then what
// needs you, what works now and the brief since the last one, and one list to pick up from. With `?project=<id>` it is that
// project's new chat: its crew answers and the feed is the project's; `?agent=<id>` starts with that agent.
// The box is the chat slice's `MessageBox`; the chat is made on send, then the files go up, then the message.
import { formatAge, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Card, Select, Spinner, cx } from "@zorel/ui"
import { ChevronRight, ErrorIcon, Clock, ListCheck } from "@zorel/icons"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { agentName, chatTitle, statusLabel } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { briefRows, feedIn, opensRunPage, runBroke, unreadDot } from "../../shell/rules"
import { MessageBox, type Draft, type MessageBoxHandle } from "../chat/composer"
import type { MenuOption, Trigger } from "../chat/composer/rules"
import { people, skillScopes, skills } from "../chat/composer/sources"
import { uploadFile } from "../chat/composer/upload"
import { ModelPicker, choiceOfAgent, defaultChoice, type ModelChoice } from "../chat/model-picker"
import { personName } from "../onboarding/prefs"
import { SetupNotice, useMissing } from "../../shell/setup-notice"
import { KIND_ICON } from "../artifacts/kind-icons"
import { useShell } from "../../shell/store"
import { TopBar } from "../../shell/top-bar"
import type { Agent, Routine, RoutineRun, Today } from "../../shell/types"
import { due } from "./activity"
import { callable } from "../../shell/crew"
import type { ArtifactMeta } from "@zorel/client"
import { shownOf } from "../../artifacts/shared/shown-title"
import { resumable, upcomingMeeting } from "./resume"
import { MUTED_NUM, Section } from "./section"
import { greetingAt, m } from "./messages"
import { suggestionsFor } from "./suggest"
import { crewOf, joining, membersOf, nobody, placeOf, singleOf } from "./scope"
import { WebAppInvite } from "./web-app-invite"

const COL = "w-full max-w-(--page-w)"
/** How many things to pick up from the list offers. */
const RECENT_MAX = 5
/** How many requests show here; past these, "See all" leads to the inbox. */
const NEEDS_MAX = 3

const NO_PROJECT = "none"
function nextRoutine(routines: readonly Routine[]): Routine | undefined {
  return routines.filter((r) => r.enabled && r.nextRunAt !== null).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
}

export default function Home() {
  const shell = useShell()
  const missing = useMissing()
  const person = personName().trim()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const agentParam = params.get("agent")
  const asked = params.get("project")
  const project = shell.projects.find((p) => p.id === asked) ? asked : null
  const [chosen, setChosen] = useState<string | null>(agentParam)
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
    setChosen(agentParam)
    setPicked(null)
    draftChat.current = undefined
  }, [project, agentParam])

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

  const today = useResource(() => engine.workspaces.today(), ["routines"], "home.today")
  const routines = useResource(() => engine.workspaces.routines(), ["routines"], "workspaces.routines")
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

  const memories = useResource(() => engine.chats.memories(), ["memories"], "chats.memories")
  const sources = useCallback(
    (trigger: Trigger): MenuOption[] => {
      if (trigger === "mention") return people(shell.agents.map((a) => ({ ...a, placed: place === null || place.includes(a.id) })), shell.teams, project, undefined)
      if (trigger === "skill") return skills(memories.state.kind === "ready" ? memories.state.data : [], skillScopes(project, members.map((a) => a.id)))
      return []
    },
    [shell.agents, shell.teams, project, memories.state, members]
  )
  // An empty reason still blocks Send but shows no line: the "Who" picker beside the box already says who can answer.
  const blocked = (text: string) => (missing || nobody(lists, project, chosen, text) ? "" : null)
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

  const agenda = useResource(() => engine.agenda.list(Date.now(), Date.now() + 2 * 86_400_000), [], "home.agenda")
  const meeting = agenda.state.kind === "ready" ? upcomingMeeting(agenda.state.data.items, Date.now()) : undefined
  const recent = useResource(() => engine.artifacts.list({ trashed: false, limit: RECENT_MAX }), ["artifacts"], "home.recent")
  const latestArtifacts = recent.state.kind === "ready" ? recent.state.data : []
  const ideas = suggestionsFor({ agents: shell.agents.filter((a) => !members.some((m) => m.id === a.id)), chats: shell.chats, meeting, brief, artifact: latestArtifacts[0] })
  const shownAs = (id: "needsYou" | "working" | "brief") => (feed.kind === "sections" ? feed.sections.find(([section]) => section === id)?.[1] : undefined)
  // The lists failed: one message with Try again stands for the sections made of them (they would say "loading" for good).
  const listed = !shell.failed
  const [needsShown, workingShown, briefShown] = [listed && shownAs("needsYou"), listed && shownAs("working"), shownAs("brief")]
  // Working and the brief share a row when both are there.
  const half = workingShown && briefShown ? undefined : "col-span-full"
  return (
    <div className="@container flex flex-col items-center px-6 py-10 data-[first]:pt-[clamp(2rem,11vh,7rem)]" data-first={feed.kind === "start" || undefined}>
      <TopBar title={t("nav.homeScreen")} />
      <div className={cx(COL, "flex flex-col gap-7")}>
        <header className="flex items-center gap-4">
          {/* Its room is kept while the agents load, so the greeting doesn't move when the face arrives. */}
          {(members.length > 0 || !shell.loaded) && (
            <span className="flex h-12 min-w-12 flex-none -space-x-2" aria-hidden>
              {members.slice(0, 3).map((a, i) => <AgentFace key={a.id} name={a.name} color={a.color} position={i} size={48} />)}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="m-0 text-title leading-title @[480px]:text-headline @[480px]:leading-headline font-semibold tracking-tight text-balance">{person ? m(greetingAt(new Date().getHours()), { name: person }) : t("home.title")}</h2>
            <p className="m-0 mt-1 text-body text-fg-secondary">{missing ? m("oneStep") : members.length === 0 ? m("write") : members.length === 1 ? m("writeTo", { name: members[0]!.name }) : m("writeTeam")}</p>
          </div>
        </header>
        <div className="flex w-full flex-col gap-2.5 [&_.zr-field-label]:sr-only">
          <WebAppInvite />
          {missing && <SetupNotice missing={missing} />}
          <MessageBox
            ref={box}
            large
            autoFocus
            placeholder={t("home.placeholder")}
            sources={sources}
            blocked={blocked}
            onSubmit={submit}
            bar={<Who crew={crew} callable={callableNow} single={singleOf(lists, project, chosen)} onPick={setChosen} />}
            tools={
              <>
                <Select
                  variant="toolbar"
                  size="sm"
                  label={t("home.project")}
                  value={project ?? NO_PROJECT}
                  onChange={(id) => setParams(id === NO_PROJECT ? {} : { project: id })}
                  options={[{ id: NO_PROJECT, label: t("home.noProject") }, ...shell.projects.map((p) => ({ id: p.id, label: p.name }))]}
                />
                <ModelPicker value={choiceFor([])} onChange={setPicked} automatic above={false} onSetUp={(provider) => navigate(`/settings/providers?provider=${provider}`)} />
              </>
            }
          />
          {busy && <Spinner label={t("common.loading")} />}
        </div>
        {project === null && (
          <Section title={t("home.suggestions.title")}>
            <RowList size="task">
              {ideas.map((idea) => <Row key={idea.id} icon={<RowMark>{idea.icon}</RowMark>} title={idea.label} detail={idea.detail} onPress={() => box.current?.setDraft({ text: idea.text, files: [] })} />)}
            </RowList>
          </Section>
        )}
      </div>
      <div className={cx(COL, "mt-7 grid grid-cols-1 gap-x-3.5 gap-y-7 *:min-w-0 @[640px]:grid-cols-2")}>
        {shell.failed && <div className="col-span-full"><Failed onRetry={shell.reload} detail={shell.failed} /></div>}
        {needsShown && <div className="col-span-full"><NeedsYou shown={needsShown} approvals={needs} /></div>}
        {workingShown && <div className={half}><Working shown={workingShown} chats={working} /></div>}
        {briefShown && <div className={half}><Brief shown={briefShown} today={brief} routines={routines.state.kind === "ready" ? routines.state.data : []} nextRun={nextRun} onRetry={today.reload} /></div>}
        {listed && project === null && <div className="col-span-full"><Recent loading={!shell.loaded || recent.state.kind === "loading"} artifacts={latestArtifacts} /></div>}
      </div>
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
  return <Select variant="toolbar" size="sm" label={t("home.whoAnswers")} value={single?.id ?? null} onChange={onPick} options={callable.map((a, i) => ({ id: a.id, label: a.name, hint: a.title || undefined, mark: <AgentFace name={a.name} color={a.color} position={i} size={20} /> }))} placeholder={t("home.addAgents")} />
}

type RowSize = "task" | "brief"

// One lookup per size. Every list keeps the same columns (a 28px mark, then the text at 54px), so they line up down the page.
const ROW_BOX: Record<RowSize, string> = {
  task: "gap-3 min-h-(--row-h) px-3.5 py-2.5",
  brief: "gap-3 min-h-11 px-3.5 py-2.5 text-body-xs text-fg-secondary"
}
const ROW_TITLE = "text-body-sm leading-5 font-medium"
const ROW_DETAIL = "text-small-sm leading-label"
const ROW_BASE = "flex w-full cursor-default items-center border-0 bg-transparent text-left font-[inherit] transition-colors duration-(--dur-fast) enabled:hover:bg-hover motion-reduce:transition-none"

/** A divided list on one card: rows sit edge to edge, a hairline between them starting `inset` in from the left. */
const LIST_INSET: Record<RowSize, string> = {
  task: "*:not-first:before:left-13.5 *:not-first:before:right-3.5",
  brief: "*:not-first:before:left-13.5 *:not-first:before:right-3.5"
}
// p-0!: the Card's own padding is unlayered legacy css until @zorel/ui moves to utilities.
function RowList({ size, className, children }: { size: RowSize; className?: string; children: ReactNode }) {
  return (
    <Card className={cx("flex flex-col overflow-hidden p-0! *:relative *:not-first:before:absolute *:not-first:before:top-0 *:not-first:before:h-px *:not-first:before:bg-border *:not-first:before:content-['']", LIST_INSET[size], className)}>
      {children}
    </Card>
  )
}

function Row({ icon, title, detail, tone, onPress, trailing }: { icon?: ReactNode; title: string; detail?: string; tone?: "waiting"; onPress?: () => void; trailing?: ReactNode }) {
  return (
    <button type="button" className={cx(ROW_BASE, ROW_BOX.task, "[&>svg]:shrink-0 [&>svg]:text-fg-dim")} onClick={onPress} disabled={!onPress}>
      {icon}
      <RowText>
        <span className={cx(ROW_TITLE, TRUNCATE)}>{title}</span>
        {detail && <span className={cx(ROW_DETAIL, "text-fg-muted", TRUNCATE, tone === "waiting" && "text-warning")}>{detail}</span>}
      </RowText>
      {trailing}
    </button>
  )
}

const TRUNCATE = "overflow-hidden text-ellipsis whitespace-nowrap"
/** The 28px column every row's mark sits in, whatever its own size. */
const RowMark = ({ children }: { children: ReactNode }) => <span className="grid size-7 flex-none place-items-center text-fg-muted">{children}</span>
const RowText = ({ children }: { children: ReactNode }) => <span className="flex min-w-0 flex-1 flex-col">{children}</span>

/** What to go back to, the latest first, in one list: open tasks, chats and artifacts. Nothing yet: it isn't drawn. */
function Recent({ loading, artifacts }: { loading: boolean; artifacts: readonly ArtifactMeta[] }) {
  const { agents, chats, statuses, tasks } = useShell()
  const navigate = useNavigate()
  if (loading) return <Section title={t("home.resume")}><Loading compact /></Section>
  const doing = tasks.map((task) => ({ id: task.id, icon: <ListCheck size={20} aria-hidden />, title: task.title, detail: agentName(agents, task.agentId), at: task.updatedAt, to: paths.chat(task.taskChatId ?? task.chatId) }))
  const talks = resumable(chats, statuses, RECENT_MAX).map((c) => {
    const lead = agents.findIndex((a) => a.id === c.agentIds[0])
    return { id: c.id, icon: agents[lead] && <AgentFace name={agents[lead].name} color={agents[lead].color} position={lead} size={28} />, title: chatTitle(c), detail: agents[lead]?.name, at: c.lastAt ?? c.createdAt, to: paths.chat(c.id) }
  })
  const made = artifacts.map((a) => {
    const Kind = KIND_ICON[a.kind]
    return { id: a.id, icon: <Kind size={20} aria-hidden />, title: shownOf(a), detail: undefined, at: a.updatedAt, to: `/artifacts/${a.id}` }
  })
  // A task and its chat open the same place: the task stands for both.
  const rows = [...doing, ...talks.filter((c) => !doing.some((d) => d.to === c.to)), ...made].sort((a, b) => b.at - a.at).slice(0, RECENT_MAX)
  if (rows.length === 0) return null
  return (
    <Section title={t("home.resume")}>
      <RowList size="task">
        {rows.map((r) => (
          <Row key={r.id} icon={<RowMark>{r.icon}</RowMark>} title={r.title} detail={r.detail} onPress={() => navigate(r.to)} trailing={<span className={MUTED_NUM}>{formatAge(r.at)}</span>} />
        ))}
      </RowList>
    </Section>
  )
}

function NeedsYou({ shown, approvals }: { shown: "loading" | "failed" | "rows"; approvals: ReturnType<typeof useShell>["needsYou"] }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  if (shown !== "rows") return <Section title={t("home.needsYou")}><Loading compact /></Section>
  return (
    <Section title={t("home.needsYou")} count={approvals.length} aside={approvals.length > NEEDS_MAX && <Button variant="link" onPress={() => navigate(paths.inbox)}>{t("home.seeAll", { count: approvals.length })}</Button>}>
      <RowList size="task">
        {approvals.slice(0, NEEDS_MAX).map((a) => {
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
  if (shown !== "rows") return <Section title={t("home.workingNow")}><Loading compact /></Section>
  return (
    <Section title={t("home.workingNow")} count={chats.length}>
      <RowList size="task" className="max-h-[40vh] overflow-y-auto">
        {chats.map((c) => {
          const lead = agents.findIndex((a) => a.id === c.agentIds[0])
          const status = statuses.get(c.id)
          return (
            <Row key={c.id} icon={lead >= 0 ? <AgentFace name={agents[lead]!.name} color={agents[lead]!.color} position={lead} size={28} working={status?.state === "running"} /> : <Spinner label={t("common.loading")} />} title={chatTitle(c)} detail={status ? statusLabel(status, agents) : undefined} onPress={() => navigate(paths.chat(c.id))} trailing={<i className="mr-1 size-1.75 shrink-0 rounded-full bg-accent-text ring-3 ring-accent-soft" aria-hidden />} />
          )
        })}
      </RowList>
    </Section>
  )
}

const BRIEF_ROW = cx(ROW_BASE, ROW_BOX.brief)
const BRIEF_TEXT = "min-w-0 flex-1"
const DOT = "mx-2.5 size-2 shrink-0 rounded-full bg-fg-dim data-[tone=muted]:bg-accent data-[tone=waiting]:bg-warning"

function Brief({ shown, today, routines, nextRun, onRetry }: { shown: "loading" | "failed" | "rows"; today: Today | undefined; routines: readonly Routine[]; nextRun: Routine | undefined; onRetry: () => void }) {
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
  if (shown === "loading" || !today) return <Section title={t("home.today")}><Loading compact /></Section>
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
          const broke = runBroke(run.summary)
          const said = broke ? t(`routines.runs.${broke.how}`) : run.summary || t("routines.runs.outcome.something")
          return (
            <button key={run.id} type="button" className={BRIEF_ROW} onClick={routine ? () => open(run, routine) : undefined} disabled={!routine}>
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only together with role="img" (an unread dot); otherwise the dot is aria-hidden. */}
              <i className={DOT} data-tone={dot || undefined} role={dot ? "img" : undefined} aria-label={dot ? t("notifications.unread") : undefined} aria-hidden={dot ? undefined : true} />
              <RowText>
                {routine && <span className={cx(ROW_TITLE, TRUNCATE, "text-fg")}>{routine.name}</span>}
                <span className={cx(ROW_DETAIL, "line-clamp-2", broke ? "text-danger" : "text-fg-muted")}>{said}</span>
              </RowText>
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
          <button type="button" className={cx(BRIEF_ROW, "text-fg-muted [&>svg]:mx-1.5 [&>svg]:shrink-0")} onClick={() => navigate("/routines")}>
            <Clock size={16} aria-hidden />
            <span className={BRIEF_TEXT}>{t("home.nextRun", { name: nextRun.name, time: formatTime(nextRun.nextRunAt!) })}</span>
          </button>
        )}
      </RowList>
    </Section>
  )
}



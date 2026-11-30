// Home (GPUI screens/home.rs and home/*): the greeting, the box that starts a chat, then what needs you, what works now
// and the brief since the last one, or "Start here" when there is nothing. With `?project=<id>` it is that project's new
// chat: its crew answers and the feed is the project's; `?agent=<id>` starts with that agent (its project, it answers).
// The box is the chat slice's `MessageBox`; the chat is made on send, then the files go up, then the message.
import { formatAge, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Card, Pill, Select, Spinner } from "@zorel/ui"
import { Activity, ChevronRight, FileText, Inbox as InboxIcon, Mail, Search, Users } from "lucide-react"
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
import type { Agent, Routine, RoutineRun, Today } from "../../shell/types"
import { due } from "./activity"
import { crewOf, joining, membersOf, nobody, singleOf } from "./scope"
import "./home.css"

const IDEAS = [
  { key: "home.start.summarize", icon: FileText },
  { key: "home.start.message", icon: Mail },
  { key: "home.start.research", icon: Search }
] as const

const NO_PROJECT = "none"

function nextRoutine(routines: readonly Routine[]): Routine | undefined {
  return routines.filter((r) => r.enabled && r.nextRunAt !== null).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
}

export default function Home() {
  const shell = useShell()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const agentParam = params.get("agent")
  // `?project` wins; `?agent` alone puts the box in that agent's project.
  const asked = params.get("project") ?? shell.agents.find((a) => a.id === agentParam)?.projectId ?? null
  const project = shell.projects.find((p) => p.id === asked) ? asked : null
  const [chosen, setChosen] = useState<string | null>(agentParam)
  const [picked, setPicked] = useState<ModelChoice | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<MessageBoxHandle>(null)
  const draftChat = useRef<string | undefined>(undefined) // a chat made but not sent to yet: a retry goes on in it
  const lastPing = useRef<number | undefined>(undefined)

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

  const today = useResource(() => engine.workspaces.today(), ["routines"])
  const routines = useResource(() => engine.workspaces.routines(), ["routines"])
  // A later failure keeps what was shown: only a first read that failed says so.
  const lastToday = useRef<Today | undefined>(undefined)
  if (today.state.kind === "ready") lastToday.current = today.state.data
  const brief = lastToday.current ?? undefined

  const lists = { agents: shell.agents, teams: shell.teams, chats: shell.chats, projects: shell.projects }
  const members = membersOf(lists, project, chosen)
  const callableNow = shell.agents.filter((a) => !a.builtin && a.archivedAt === null && (a.projectId === null || a.projectId === project))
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
      if (trigger === "mention") return people(shell.agents, shell.teams, project, undefined)
      if (trigger === "skill") return skills(memories.state.kind === "ready" ? memories.state.data : [], skillScopes(project, members.map((a) => a.id)))
      return []
    },
    [shell.agents, shell.teams, project, memories.state, members]
  )
  const blocked = (text: string) => (nobody(lists, project, chosen, text) ? t("home.nobody") : null)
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
  return (
    <div className="hm">
      <div className="hm-col">
        <header className="hm-head">
          {project === null && <span className="hm-greeting">{greeting}</span>}
          <h1 className="hm-title">{t("home.title")}</h1>
        </header>
        <div className="hm-box">
          <MessageBox
            ref={box}
            large
            autoFocus
            placeholder={t("home.placeholder")}
            sources={sources}
            blocked={blocked}
            onSubmit={submit}
            bar={
              <>
                <Select
                  label={t("home.project")}
                  value={project ?? NO_PROJECT}
                  onChange={(id) => setParams(id === NO_PROJECT ? {} : { project: id })}
                  options={[{ id: NO_PROJECT, label: t("home.noProject") }, ...shell.projects.map((p) => ({ id: p.id, label: p.name }))]}
                />
                <Who crew={crew} callable={callableNow} single={singleOf(lists, project, chosen)} onPick={setChosen} />
                <ModelPicker value={choiceFor([])} onChange={setPicked} automatic above={false} onSetUp={(provider) => navigate(`/settings/providers?provider=${provider}`)} />
              </>
            }
          />
          {busy && <Spinner label={t("common.loading")} />}
        </div>
        {project === null && shell.loaded && <Summary needs={needs.length} working={working.length} agents={shell.agents.filter((a) => !a.builtin && a.archivedAt === null).length} />}
      </div>
      <div className="hm-col hm-sections">
        {feed.kind === "start" ? (
          <StartHere onIdea={(key) => box.current?.setDraft({ text: t(key), files: [] })} />
        ) : (
          feed.sections.map(([section, shown]) =>
            section === "needsYou" ? (
              <NeedsYou key={section} shown={shown} approvals={needs} />
            ) : section === "working" ? (
              <Working key={section} shown={shown} chats={working} />
            ) : (
              <Brief key={section} shown={shown} today={brief} routines={routines.state.kind === "ready" ? routines.state.data : []} nextRun={nextRun} onRetry={today.reload} />
            )
          )
        )}
        {feed.kind === "sections" && project === null && feed.sections.length > 0 && <StartHere onIdea={(key) => box.current?.setDraft({ text: t(key), files: [] })} />}
      </div>
    </div>
  )
}

/** Who answers: the crew's faces (a project with a crew), or a picker of the agents that can be called. */
function Who({ crew, callable, single, onPick }: { crew: readonly Agent[]; callable: readonly Agent[]; single: Agent | undefined; onPick: (id: string) => void }) {
  if (crew.length > 0) {
    return (
      <span className="hm-crew">
        {crew.slice(0, 3).map((a, i) => <AgentFace key={a.id} color={a.color} position={i} size={20} />)}
        <span>{crew.length === 1 ? t("home.answers", { name: crew[0]!.name }) : t("home.crew", { count: crew.length })}</span>
      </span>
    )
  }
  if (callable.length === 0) return null
  return <Select label={t("home.whoAnswers")} value={single?.id ?? null} onChange={onPick} options={callable.map((a) => ({ id: a.id, label: a.name }))} placeholder={t("home.addAgents")} />
}

function Summary({ needs, working, agents }: { needs: number; working: number; agents: number }) {
  const navigate = useNavigate()
  const card = (icon: ReactNode, n: number, label: string, to: string, tone?: "warning" | "accent") => (
    <button type="button" className="hm-sum" onClick={() => navigate(to)}>
      <span className="hm-sum-icon" data-tone={tone}>{icon}</span>
      <span className="hm-sum-text"><b>{n}</b><span>{label}</span></span>
    </button>
  )
  return (
    <div className="hm-summary">
      {card(<InboxIcon size={18} aria-hidden />, needs, t("home.sum.pending"), paths.inbox, needs > 0 ? "warning" : undefined)}
      {card(<Activity size={18} aria-hidden />, working, t("home.sum.working"), paths.agents, working > 0 ? "accent" : undefined)}
      {card(<Users size={18} aria-hidden />, agents, t("home.sum.agents"), paths.agents)}
    </div>
  )
}

function Section({ title, count, aside, children }: { title: string; count?: number; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="hm-section" aria-label={title}>
      <div className="hm-section-head">
        <h2>{title}</h2>
        {count !== undefined && <Pill>{count}</Pill>}
        <span className="ap-grow" />
        {aside}
      </div>
      {children}
    </section>
  )
}

const Skeleton = ({ rows }: { rows: number }) => (
  <div className="hm-skeleton" aria-busy="true">
    {Array.from({ length: rows }, (_, i) => <span key={i} />)}
  </div>
)

function Row({ icon, title, detail, tone, onPress, trailing }: { icon?: ReactNode; title: string; detail?: string; tone?: "waiting"; onPress?: () => void; trailing?: ReactNode }) {
  return (
    <button type="button" className="hm-row" onClick={onPress} disabled={!onPress}>
      {icon}
      <span className="hm-row-text">
        <span className="hm-row-title">{title}</span>
        {detail && <span className="hm-row-detail" data-tone={tone}>{detail}</span>}
      </span>
      {trailing}
    </button>
  )
}

function NeedsYou({ shown, approvals }: { shown: "loading" | "failed" | "rows"; approvals: ReturnType<typeof useShell>["needsYou"] }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  if (shown !== "rows") return <Section title={t("home.needsYou")}><Skeleton rows={2} /></Section>
  return (
    <Section title={t("home.needsYou")} count={approvals.length} aside={<Button variant="ghost" size="sm" onPress={() => navigate(paths.inbox)}>{t("home.seeAll", { count: approvals.length })}</Button>}>
      <Card className="hm-rows">
        {approvals.slice(0, 3).map((a) => {
          const i = agents.findIndex((g) => g.id === a.agentId)
          return (
            <Row key={a.id} icon={<AgentFace color={agents[i]?.color} position={Math.max(i, 0)} size={32} />} title={a.summary} detail={`${agentName(agents, a.agentId)} · ${formatAge(a.createdAt)}`} tone="waiting" onPress={() => navigate(paths.inbox)} trailing={<ChevronRight size={16} aria-hidden />} />
          )
        })}
      </Card>
    </Section>
  )
}

function Working({ shown, chats }: { shown: "loading" | "failed" | "rows"; chats: ReturnType<typeof useShell>["chats"] }) {
  const { agents, statuses } = useShell()
  const navigate = useNavigate()
  if (shown !== "rows") return <Section title={t("home.workingNow")}><Skeleton rows={1} /></Section>
  return (
    <Section title={t("home.workingNow")} count={chats.length}>
      <Card className="hm-rows hm-scroll">
        {chats.map((c) => {
          const lead = agents.findIndex((a) => a.id === c.agentIds[0])
          const status = statuses.get(c.id)
          return (
            <Row key={c.id} icon={lead >= 0 ? <AgentFace color={agents[lead]!.color} position={lead} size={32} /> : <Spinner label={t("common.loading")} />} title={chatTitle(c)} detail={status ? statusLabel(status, agents) : undefined} onPress={() => navigate(paths.chat(c.id))} trailing={<ChevronRight size={16} aria-hidden />} />
          )
        })}
      </Card>
    </Section>
  )
}

function Brief({ shown, today, routines, nextRun, onRetry }: { shown: "loading" | "failed" | "rows"; today: Today | undefined; routines: readonly Routine[]; nextRun: Routine | undefined; onRetry: () => void }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  if (shown === "failed") {
    return (
      <Section title={t("home.today")}>
        <div role="alert" className="hm-retry">
          <span>{t("home.todayFailed")}</span>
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
    <Section title={t("home.today")} aside={<span className="hm-since">{t("home.todaySince", { time: formatTime(today.from) })}</span>}>
      <Card className="hm-rows">
        {[...today.needs, ...today.found].map((run) => {
          const routine = routines.find((r) => r.id === run.routineId)
          const i = agents.findIndex((a) => a.id === routine?.agentId)
          const dot = unreadDot(run)
          return (
            <Row
              key={run.id}
              icon={routine ? <AgentFace color={agents[i]?.color} position={Math.max(i, 0)} size={32} /> : undefined}
              title={run.summary || t("routines.runs.outcome.something")}
              detail={[routine?.name, formatAge(run.createdAt)].filter(Boolean).join(" · ")}
              onPress={routine ? () => open(run, routine) : undefined}
              trailing={dot && <i className="hm-dot" data-tone={dot} role="img" aria-label={t("notifications.unread")} />}
            />
          )
        })}
        {today.quiet > 0 && <Row title={t("today.quiet", { count: today.quiet })} onPress={() => navigate("/routines")} />}
        {nextRun && <Row title={t("home.nextRun", { name: nextRun.name, time: formatTime(nextRun.nextRunAt!) })} onPress={() => navigate("/routines")} />}
      </Card>
    </Section>
  )
}

function StartHere({ onIdea }: { onIdea: (key: (typeof IDEAS)[number]["key"]) => void }) {
  return (
    <Card className="hm-start">
      <div className="hm-start-head">
        <AgentFace position={0} size={40} />
        <div className="hm-row-text">
          <span>{t("home.start.title")}</span>
          <span className="hm-row-detail">{t("home.start.hint")}</span>
        </div>
      </div>
      <div className="hm-ideas">
        {IDEAS.map(({ key, icon: Icon }) => (
          <Button key={key} size="sm" onPress={() => onIdea(key)}>
            <Icon size={14} aria-hidden /> {t(key)}
          </Button>
        ))}
      </div>
    </Card>
  )
}


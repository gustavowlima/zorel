// Home: the greeting and the box that starts a chat with its pickers, then what waits on the person and what to pick up from;
// beside them who works now, today on a line and the brief since the last one (under the rest in a narrow sheet). With
// `?project=<id>` it is that project's new chat: its crew answers and the feed is the project's; `?agent=<id>` starts with that agent.
// The box is the chat slice's `MessageBox`; the chat is made on send, then the files go up, then the message.
import { formatAge, locale, t } from "@zorel/i18n"
import { AgentFace, Button, Card, Select, Spinner, usePhone, iconTileStyles } from "@zorel/ui"
import { ChevronRight, ListCheck, CommentIcon } from "@zorel/icons"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { agentOptions } from "../../components/agent-options"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { agentName, chatTitle } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { briefRows, feedIn, workChat } from "../../shell/rules"
import { MessageBox, type Draft, type MessageBoxHandle } from "../chat/composer"
import type { MenuOption, Trigger } from "../chat/composer/rules"
import { people, skillScopes, skills } from "../chat/composer/sources"
import { uploadFile } from "../chat/composer/upload"
import { ModelPicker, choiceOfAgent, defaultChoice, type ModelChoice } from "../chat/model-picker"
import { personName } from "../onboarding/prefs"
import { SetupNotice, useMissing } from "../../shell/setup-notice"
import { KIND_ICON } from "../artifacts/kind-icons"
import { ownChats, useShell } from "../../shell/store"
import { PhoneHomeBar } from "../../shell/phone-tabs"
import { TopBar } from "../../shell/top-bar"
import type { Agent, Routine, Today } from "../../shell/types"
import { due } from "./activity"
import { callable } from "../../shell/crew"
import type { ArtifactMeta } from "@zorel/client"
import { shownOf } from "../../artifacts/shared/shown-title"
import { lastActivity, recentWork, upcomingMeeting } from "./resume"
import { useOpenNewAgent } from "../agents/new-agent/new-agent-host"
import { isEmpty, onRecover, recall, recover, remember, retryFor } from "./memory"
import { CARD, Section } from "./section"
import { Brief, Day, useTimeline, Working } from "./side"
import { Waiting } from "./waiting"
import { greetingAt, m } from "./messages"
import { suggestionsFor } from "./suggest"
import { crewOf, joining, membersOf, nobody, placeOf } from "./scope"
import { WebAppInvite } from "./web-app-invite"

/** How many things to pick up from the list offers. */
const RECENT_MAX = 5

const NO_PROJECT = "none"
function nextRoutine(routines: readonly Routine[]): Routine | undefined {
  return routines.filter((r) => r.enabled && r.nextRunAt !== null).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
}

export default function Home() {
  const shell = useShell()
  const phone = usePhone()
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
  const [written, setWritten] = useState<Draft>(() => recall(project))
  const openNewAgent = useOpenNewAgent()
  const box = useRef<MessageBoxHandle>(null)
  const lastPing = useRef<number | undefined>(undefined)

  // `?draft` (the first run's "Start"): the person's own words wait in the box, unsent, and the address forgets them.
  const draftParam = params.get("draft")
  useEffect(() => {
    if (draftParam === null) return
    box.current?.setDraft({ text: draftParam, files: [] })
    setParams((p) => (p.delete("draft"), p), { replace: true })
  }, [draftParam, setParams])

  // Each project keeps its own unsent request: the box is remounted per project (its `key`), so nothing crosses over.
  const onDraft = useCallback((draft: Draft) => {
    setWritten(draft)
    remember(project, draft)
  }, [project])
  useEffect(() => onRecover(project, (draft, reason) => box.current?.restore(draft, reason)), [project])

  // Another place or another asked agent: a fresh scope.
  useEffect(() => {
    setChosen(agentParam)
    setPicked(null)
  }, [project, agentParam])

  // The person is here: now, and on each focus.
  useEffect(() => {
    const ping = () => {
      if (!due(lastPing.current, Date.now())) return
      lastPing.current = Date.now()
      engine.workspaces.activity(locale()).catch((e: unknown) => console.warn("activity", e))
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
  const routineList = routines.state.kind === "ready" ? routines.state.data : []
  const reviews = project === null ? shell.reviews : shell.reviews.filter((item) => {
    if (item.kind === "yours") return item.task.projectId === project
    const id = item.kind === "card" ? item.approval.chatId : routineList.find((r) => r.id === item.step.routineId)?.chatId
    return shell.chats.some((c) => c.id === id && c.projectId === project)
  })
  const working = shell.chats
    .filter((c) => shell.statuses.get(c.id)?.state === "running" && inProject(c.projectId))
    .sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
  const nextRun = routines.state.kind === "ready" ? nextRoutine(routines.state.data) : undefined

  const feed = feedIn(project === null ? "all" : "project", {
    listsLoaded: shell.loaded,
    waiting: reviews.length,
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
  const blocked = (text: string) => {
    if (busy || missing || !shell.loaded) return ""
    if (asked && !project) return t("home.suggestions.missingProject")
    if (chosen !== null && members.length === 0) return t("home.suggestions.missingAgent")
    return nobody(lists, project, chosen, text) ? "" : null
  }
  // What stands between a written task and Send, once the lists arrived: no agent at all, or none in this project.
  const noAgent = missing === "agent"
  const emptyProject = shell.loaded && !missing && project !== null && callableNow.length === 0
  // The editor takes the focus first, so closing the modal gives it back there.
  const prepare = (start?: "browse" | "scratch") => {
    box.current?.focus()
    openNewAgent(project ? { kind: "project", id: project } : null, {
      text: written.text.trim(),
      hasFiles: written.files.length > 0,
      ...(start ? { start } : {}),
      onDone: () => {} // the host comes back here with who was made picked; the message waits for Send
    })
  }
  const hasText = written.text.trim() !== ""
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
    // A retry of a failed send goes on in its chat, when project, recipients and model are all the same.
    const madeWith = JSON.stringify([project, agentIds, choice.model, choice.accountId, choice.effort, choice.pinned])
    const retry = retryFor(project, draft, madeWith)
    let id = retry?.chatId
    let clientId = retry?.clientId ?? crypto.randomUUID()
    let attachmentIds = retry?.attachments ?? []
    void (async () => {
      if (retry) {
        // A different device may have deleted the chat or changed its members.
        const chat = (await engine.workspaces.chats()).find((c) => c.id === retry.chatId)
        if (!chat || chat.projectId !== project || JSON.stringify(chat.agentIds) !== JSON.stringify(agentIds)) {
          id = undefined
          clientId = crypto.randomUUID()
          attachmentIds = []
        }
      }
      id ??= (await engine.workspaces.createChat({ projectId: project, model: choice.model, accountId: choice.accountId, effort: choice.effort, agentIds, modelPinned: choice.pinned }).catch(() => Promise.reject(new Error(t("chat.sendFailed"))))).id
      for (const file of draft.files.slice(attachmentIds.length)) {
        attachmentIds.push(await uploadFile(id, file).catch((e: unknown) => (console.error("upload:", e), Promise.reject(new Error(t("composer.uploadFailed", { name: file.name }))))))
      }
      await engine.composer.send({ chatId: id, clientId, text: draft.text, attachmentIds }).catch((e: unknown) => (console.error("send:", e), Promise.reject(new Error(t("chat.sendFailed")))))
      return id
    })().then(
      (id) => {
        shell.reloadChats()
        navigate(paths.chat(id))
      },
      (e: Error) => {
        setBusy(false)
        recover(project, draft, e.message, id ? { chatId: id, clientId, config: madeWith, attachments: attachmentIds } : undefined)
      }
    )
  }

  const agenda = useResource(() => engine.agenda.list(Date.now(), Date.now() + 2 * 86_400_000), [], "home.agenda")
  const meeting = agenda.state.kind === "ready" ? upcomingMeeting(agenda.state.data.items, Date.now()) : undefined
  const recent = useResource(() => engine.artifacts.list({ trashed: false, limit: RECENT_MAX }), ["artifacts"], "home.recent")
  const latestArtifacts = recent.state.kind === "ready" ? recent.state.data : []
  const recentItems = useMemo(() => recentWork(ownChats(shell.chats, shell.desk), shell.statuses, shell.tasks, shell.needsYou, RECENT_MAX), [shell.chats, shell.statuses, shell.tasks, shell.needsYou])
  const ideas = suggestionsFor({ agents: callableNow.filter((a) => !members.some((m) => m.id === a.id)), chats: shell.chats, meeting, brief, artifact: latestArtifacts[0], failed: recentItems.talks.find((c) => shell.statuses.get(c.id)?.state === "failed"), latest: recentItems.talks[0] })
  const shownAs = (id: "needsYou" | "working" | "brief") => (feed.kind === "sections" ? feed.sections.find(([section]) => section === id)?.[1] : undefined)
  // The lists failed: one message with Try again stands for the sections made of them (they would say "loading" for good).
  const listed = !shell.failed
  const moments = useTimeline(project === null ? routineList : [])
  // A next run that today's line already shows isn't said again in the brief.
  const laterRun = nextRun && !moments.some((x) => x.routineId === nextRun.id && x.state === "next") ? nextRun : undefined
  const [needsShown, workingShown, briefShown] = [listed && shownAs("needsYou"), listed && shownAs("working"), shownAs("brief")]
  const onlyNext = briefShown === "rows" && brief && brief.needs.length + brief.found.length + brief.quiet === 0 && !laterRun
  const dateLine = new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long" }).format(new Date())
  const Greeting = phone ? "h1" : "h2" // on a wider window the bar has the h1
  return (
    <div className="@container h-full">
      {phone && <PhoneHomeBar />}
      {!phone && (
        <TopBar title={t("nav.homeScreen")}>
          <span className="text-small text-fg-muted first-letter:uppercase">{dateLine}</span>
        </TopBar>
      )}
      {/* The work in the middle, what goes on beside it; each scrolls by itself. On a narrow window that goes under the work. */}
      <div className="flex flex-col phone:gap-8 phone:px-(--page-pad) phone:pt-2 phone:pb-8 @[980px]:h-full @[980px]:flex-row">
        <div className="zr-fade-end min-w-0 phone:contents @[980px]:flex-1 @[980px]:overflow-y-auto">
        <div className="mx-auto flex w-full max-w-180 min-w-0 flex-col gap-9 px-(--page-pad) pt-10 pb-12 phone:contents">
          <div className="flex min-w-0 flex-col gap-5">
            <header>
              <p className="m-0 hidden text-small text-fg-muted first-letter:uppercase phone:block">{dateLine}</p>
              <Greeting className="m-0 text-metric leading-metric font-semibold tracking-[-0.02em] text-balance phone:mt-1 phone:text-headline phone:leading-headline phone:tracking-[-0.03em]">{person ? m(greetingAt(new Date().getHours()), { name: person }) : t("home.title")}</Greeting>
            </header>
            <div className="flex w-full flex-col gap-2 [&_.zr-field-label]:sr-only">
              <MessageBox
                key={project ?? NO_PROJECT}
                ref={box}
                large
                autoFocus
                placeholder={t(shell.loaded && callableNow.length === 0 ? "home.placeholderNoAgent" : "home.placeholder")}
                initialText={recall(project).text}
                initialFiles={recall(project).files}
                onDraftChange={onDraft}
                sources={sources}
                blocked={blocked}
                onSubmit={submit}
                notice={missing === "ai" && <SetupNotice missing="ai" />}
                tools={<div className="flex min-w-0 flex-wrap items-center gap-1 whitespace-nowrap">
                  <Who crew={chosen === null ? crew : members.length > 1 ? members : []} callable={callableNow} single={members[0]} onPick={setChosen} />
                  <Select
                    variant="toolbar" size="sm"
                    label={t("home.project")}
                    value={project ?? NO_PROJECT}
                    onChange={(id) => setParams(id === NO_PROJECT ? {} : { project: id })}
                    options={[{ id: NO_PROJECT, label: t("home.noProject") }, ...shell.projects.map((p) => ({ id: p.id, label: p.name }))]}
                  />
                  <ModelPicker value={choiceFor([])} onChange={setPicked} automatic above={false} onSetUp={(provider) => navigate(`/settings/providers/${provider}`)} />
                </div>}
              />
              {noAgent && (
                <Card className="mt-2 flex flex-wrap items-center gap-3">
                  <div className="min-w-52 flex-1">
                    <p className="m-0 font-medium">{t("setupNotice.agent")}</p>
                    <p className="m-0 mt-1 text-small text-fg-muted">{t("home.prepare.review")}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button variant="primary" onPress={() => prepare(hasText ? undefined : "browse")}>{t(hasText ? "home.prepare.action" : "home.prepare.choose")}</Button>
                    {hasText && <Button onPress={() => prepare("browse")}>{t("home.prepare.choose")}</Button>}
                    <Button onPress={() => prepare("scratch")}>{t("home.prepare.scratch")}</Button>
                  </div>
                </Card>
              )}
              {emptyProject && (
                <div className="flex flex-col items-center gap-2 text-center">
                  <p className="m-0 text-small text-fg-muted">{t("home.prepare.emptyProject")}</p>
                  <Button variant="primary" onPress={() => navigate(paths.project(project!))}>{t("home.prepare.openProject")}</Button>
                </div>
              )}
              <WebAppInvite />
              {busy && <Spinner label={t("common.loading")} />}
            </div>
          </div>
          {shell.failed && <Failed onRetry={shell.reload} detail={shell.failed} />}
          {shell.retryReviews && <div role="alert" className="flex items-center justify-between gap-3 text-small">
            {t("home.suggestions.pendingError")} <Button size="sm" onPress={shell.retryReviews}>{t("common.retry")}</Button>
          </div>}
          {reviews.length > 0 ? <Waiting items={reviews} routines={routineList} lead={!noAgent && !emptyProject && missing !== "ai"} /> :
            !shell.retryReviews && (needsShown || shell.reviewsLoading) && <Section title={t("home.needsYou")}><Loading compact /></Section>}
          {project === null && <Recent loading={!shell.loaded || recent.state.kind === "loading"} artifacts={latestArtifacts} work={recentItems} />}
          {project === null && isEmpty(written) && (
            <Section title={t("home.suggestions.title")} className="phone:order-last">
              <div className={CARD}>
                {ideas.map((idea) => (
                  <Row key={idea.id} label={idea.label} title={idea.label} detail={idea.detail} icon={idea.icon}
                    onPress={() => idea.to ? navigate(idea.to) : box.current?.setDraft({ text: idea.text ?? "", files: [] })} />
                ))}
              </div>
            </Section>
          )}
        </div>
        </div>
        {/* The same titles and cards as the work, on the same page: what goes on beside it, not a panel. */}
        <aside className="zr-fade-end flex min-w-0 flex-none flex-col gap-8 px-(--page-pad) pb-10 empty:hidden phone:px-0 phone:pb-0 not-phone:@max-[980px]:mx-auto not-phone:@max-[980px]:w-full not-phone:@max-[980px]:max-w-180 @[980px]:w-88 @[980px]:overflow-x-hidden @[980px]:overflow-y-auto @[980px]:pt-10">
          {listed && <Working loading={workingShown === "loading"} chats={working} agents={callableNow} />}
          <Day moments={moments} />
          {briefShown && !onlyNext && <Brief shown={briefShown} today={brief} routines={routineList} nextRun={laterRun} onRetry={today.reload} />}
        </aside>
      </div>
    </div>
  )
}

/** Who answers: the crew's faces (a project with a crew), or a picker of the agents that can be called. */
function Who({ crew, callable, single, onPick }: { crew: readonly Agent[]; callable: readonly Agent[]; single: Agent | undefined; onPick: (id: string) => void }) {
  const { agents } = useShell()
  if (crew.length > 0) {
    return (
      <span className="inline-flex h-(--control-h-xs) items-center gap-1.5 rounded-full bg-control pr-2.5 pl-1 text-small font-medium">
        {crew.slice(0, 3).map((a, i) => <AgentFace key={a.id} name={a.name} color={a.color} position={i} size={20} />)}
        <span>{crew.length === 1 ? t("home.answers", { name: crew[0]!.name }) : t("home.crew", { count: crew.length })}</span>
      </span>
    )
  }
  if (callable.length === 0) return null
  return <Select variant="toolbar" size="sm" label={t("home.whoAnswers")} value={single?.id ?? null} onChange={onPick} options={agentOptions(callable, agents)} placeholder={t("home.addAgents")} />
}

/** One line of a list in the left column: a quiet mark, the title, what it is under it, a chevron. */
function Row({ icon, kind, title, detail, label, onPress }: { icon: ReactNode; kind?: string | undefined; title: string; detail?: string | undefined; /** Its name, when the detail is not part of it. */ label?: string; onPress: () => void }) {
  return (
    <button type="button" aria-label={label} className="flex min-h-17 w-full cursor-default items-center gap-3.5 border-0 bg-transparent px-5 py-3 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover active:bg-select motion-reduce:transition-none phone:px-0" onClick={onPress}>
      <span className={iconTileStyles} data-kind={kind}>{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{title}</span>
        {detail && <span className="truncate text-small text-fg-muted">{detail}</span>}
      </span>
      <ChevronRight size={16} aria-hidden className="shrink-0 text-fg-muted" />
    </button>
  )
}

/** What to go back to, the latest first, in one list: open tasks, chats and artifacts. Nothing yet: it isn't drawn. */
function Recent({ loading, artifacts, work }: { loading: boolean; artifacts: readonly ArtifactMeta[]; work: ReturnType<typeof recentWork> }) {
  const { agents, statuses } = useShell()
  const navigate = useNavigate()
  if (loading) return <Section title={t("home.resume")} className="phone:order-last"><Loading compact /></Section>
  const doing = work.doing.map((task) => ({ id: task.id, kind: undefined, icon: <ListCheck size={16} aria-hidden />, title: task.title, who: agentName(agents, task.agentId), at: task.updatedAt, to: paths.chat(workChat(task)) }))
  const talks = work.talks.map((c) => ({ id: c.id, kind: undefined, icon: <CommentIcon size={16} aria-hidden />, title: chatTitle(c), who: agents.find((a) => a.id === c.agentIds[0])?.name, at: lastActivity(c, statuses.get(c.id)?.updatedAt), to: paths.chat(c.id) }))
  const made = artifacts.map((a) => {
    const Kind = KIND_ICON[a.kind]
    return { id: a.id, kind: a.kind, icon: <Kind size={16} aria-hidden />, title: shownOf(a), who: undefined, at: a.updatedAt, to: `/artifacts/${a.id}` }
  })
  // A task and its chat open the same place: the task stands for both.
  const rows = [...doing, ...talks, ...made].sort((a, b) => b.at - a.at).slice(0, RECENT_MAX)
  if (rows.length === 0) return null
  return (
    <Section title={t("home.resume")} className="phone:order-last">
      <div className={CARD}>
        {rows.map((r) => <Row key={r.id} icon={r.icon} kind={r.kind} title={r.title} detail={[r.who, formatAge(r.at)].filter(Boolean).join(" · ")} onPress={() => navigate(r.to)} />)}
      </div>
    </Section>
  )
}

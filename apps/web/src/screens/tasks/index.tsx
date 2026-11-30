// Tarefas (spec 030 T011, 027 design): every task by its live state. Tabs Hoje (open tasks), Todas (plus the ones closed
// in the last 7 days) and Agendados (routines with their next run); Lista or Quadro (remembered); filters by channel and
// agent. The live state is derived (rules.ts), so it moves with the statuses and approvals; closing is the only write
// (PATCH /api/tasks/:id), and the engine's "tasks" change brings it back.
import { t } from "@zorel/i18n"
import { Button, PillSelect, Segmented, type PillOption } from "@zorel/ui"
import { Loaded } from "../../components/loaded"
import { AlarmClock, Plus } from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { time } from "../agenda/format"
import { Board } from "./board"
import { useLive, useSuggestions, useTasksData, type TasksData } from "./data"
import { m } from "./messages"
import { NewTaskDialog } from "./new-task-dialog"
import { usePref } from "./prefs"
import { callable, keeps, lastUsed, OPEN, recentlyClosed, stateOf, type Filters, type TaskState } from "./rules"
import { Suggestions } from "./suggestions"
import { agentName, Face, Group, TaskRow, type Crew } from "./task-row"
import type { Task } from "./types"
import "./tasks.css"

/** How long the "task created" notice stays. */
const CREATED_TOAST_MS = 6000

type Tab = "today" | "all" | "scheduled"
const TABS: readonly Tab[] = ["today", "all", "scheduled"]
const VIEWS = ["list", "board"] as const

const isEditable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

export default function Tasks() {
  const navigate = useNavigate()
  const data = useTasksData()
  const { statuses, approvals } = useLive()
  const suggestions = useSuggestions()
  const [tab, setTab] = useState<Tab>("today")
  const [view, setView] = usePref<(typeof VIEWS)[number]>("zorel.tasksView", VIEWS, "list")
  const [filters, setFilters] = useState<Filters>({ channel: null, agent: null })
  const [dialog, setDialog] = useState<{ start: boolean } | null>(null)
  const [created, setCreated] = useState<{ task: Task; n: number } | null>(null)
  const [suggestFailed, setSuggestFailed] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [updateFailed, setUpdateFailed] = useState(false)

  const open = useCallback((chatId: string) => navigate(`/chat/${encodeURIComponent(chatId)}`), [navigate])

  // N: Nova tarefa, when no field or dialog has the keys.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const plain = !(event.ctrlKey || event.altKey || event.metaKey)
      if (event.key.toLowerCase() === "n" && plain && !isEditable(event.target) && !document.querySelector('[role="dialog"]')) {
        event.preventDefault()
        setDialog({ start: true })
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    if (!created) return
    const timer = setTimeout(() => setCreated(null), CREATED_TOAST_MS)
    return () => clearTimeout(timer)
  }, [created])

  const reload = data.reload
  const write = (task: Promise<unknown>) =>
    task.then(() => setUpdateFailed(false)).catch((error) => {
      console.error("task:", error)
      setUpdateFailed(true)
    }).finally(reload)
  const close = (task: Task, closed: "done" | null) => write(engine.tasks.close(task.id, closed))
  const start = (task: Task) => write(engine.tasks.start(task.id))

  const startSuggestion = (id: string) => {
    if (data.state.kind !== "ready") return
    const { agents, chats } = data.state.data
    const agent = lastUsed(chats, callable(agents, null).map((a) => a.id))
    if (!agent) return setSuggestFailed(true)
    setSuggestFailed(false)
    engine.tasks
      .startSuggestion(id, agent)
      .then(({ chatId }) => {
        setHidden((all) => new Set(all).add(id))
        reload()
        open(chatId)
      })
      .catch((error) => {
        console.error("start suggestion:", error)
        setSuggestFailed(true)
      })
  }
  const hideSuggestion = (id: string) => {
    setHidden((all) => new Set(all).add(id)) // gone at once; back if the engine refused
    engine.tasks.hideSuggestion(id).catch((error) => {
      console.error("hide suggestion:", error)
      setHidden((all) => {
        const next = new Set(all)
        next.delete(id)
        return next
      })
    })
  }

  const newButton = (id?: string) => (
    <Button variant="primary" size="sm" id={id} onPress={() => setDialog({ start: true })}>
      <Plus size={16} strokeWidth={1.6} aria-hidden />
      {t("tasks.new.button")}
    </Button>
  )

  const shownSuggestions = suggestions.state.kind === "ready" ? suggestions.state.data.filter((s) => !hidden.has(s.id)) : []

  const body = (
    <Loaded resource={data.state} reload={reload} failedDetail={t("common.loadFailedHint")}>
      {(d) => (
        <TasksBoard
          data={d}
          statuses={statuses}
          approvals={approvals}
          tab={tab}
          view={view}
          filters={filters}
          setFilters={setFilters}
          setView={setView}
          suggestions={shownSuggestions}
          suggestFailed={suggestFailed}
          updateFailed={updateFailed}
          onOpen={open}
          onClose={close}
          onStart={start}
          onNew={(startNow) => setDialog({ start: startNow })}
          onSeeAll={(done) => {
            if (done) setTab("all")
            setView("list")
          }}
          onStartSuggestion={startSuggestion}
          onHideSuggestion={hideSuggestion}
          newButton={newButton}
        />
      )}
    </Loaded>
  )

  const ready = data.state.kind === "ready" ? data.state.data : null
  return (
    <div className="tasks-screen">
      <TopBar title={t("tasks.title")}>
        <Segmented role="tabs" label={t("tasks.title")} options={TABS.map((id) => ({ id, label: t(`tasks.tabs.${id}`) }))} value={tab} onChange={(id) => setTab(id as Tab)} />
        {newButton("tasks-new")}
      </TopBar>
      {body}
      {created && (
        <div className="task-toast" role="status">
          <span>{created.task.taskChatId ? t("tasks.new.started") : t("tasks.new.planned")}</span>
          {created.task.taskChatId ? (
            <Button size="sm" onPress={() => (setCreated(null), open(created.task.taskChatId!))}>
              {t("tasks.new.open")}
            </Button>
          ) : (
            <Button size="sm" onPress={() => (setCreated(null), void start(created.task))}>
              {t("tasks.begin")}
            </Button>
          )}
        </div>
      )}
      {dialog && ready && (
        <NewTaskDialog
          channel={filters.channel}
          start={dialog.start}
          agents={ready.agents}
          chats={ready.chats}
          projects={ready.projects}
          onClose={() => setDialog(null)}
          onCreated={(task) => {
            setCreated((c) => ({ task, n: (c?.n ?? 0) + 1 }))
            reload()
          }}
        />
      )}
    </div>
  )
}

interface BoardProps {
  data: TasksData
  statuses: Crew["statuses"]
  approvals: Parameters<typeof stateOf>[1]
  tab: Tab
  view: (typeof VIEWS)[number]
  filters: Filters
  setFilters: (f: Filters) => void
  setView: (v: (typeof VIEWS)[number]) => void
  suggestions: Parameters<typeof Suggestions>[0]["suggestions"]
  suggestFailed: boolean
  updateFailed: boolean
  onOpen: (chatId: string) => void
  onClose: (task: Task, closed: "done" | null) => void
  onStart: (task: Task) => void
  onNew: (start: boolean) => void
  onSeeAll: (done: boolean) => void
  onStartSuggestion: (id: string) => void
  onHideSuggestion: (id: string) => void
  newButton: (id?: string) => ReactNode
}

function TasksBoard(p: BoardProps) {
  const { data, tab, view, filters } = p
  const crew: Crew = { agents: data.agents, statuses: p.statuses }
  const now = Date.now()
  const today = tab === "today"

  const open = useMemo(
    () => data.open.filter((task) => keeps(task, filters)).map((task) => ({ task, state: stateOf(task, p.approvals, p.statuses) })),
    [data.open, filters, p.approvals, p.statuses]
  )
  const closed = useMemo(() => recentlyClosed(data.closed, now).filter((task) => keeps(task, filters)), [data.closed, filters, now])

  if (tab === "scheduled") return <Scheduled data={data} onOpen={p.onOpen} />

  const board = view === "board"
  const everyone = { id: "", label: t("tasks.filter.everyone") }
  const channels: PillOption[] = [everyone]
  const agents: PillOption[] = [everyone]
  for (const task of [...data.open, ...data.closed]) {
    if (!channels.some((o) => o.id === task.chatId)) channels.push({ id: task.chatId, label: `# ${task.chatTitle}` })
    if (!agents.some((o) => o.id === task.agentId)) agents.push({ id: task.agentId, label: agentName(data.agents, task.agentId), mark: <Face agents={data.agents} id={task.agentId} size={16} /> })
  }
  const openCount = t("tasks.open", { count: open.length })
  const count = today && p.suggestions.length > 0 ? `${openCount} · ${t("tasks.suggestionCount", { count: p.suggestions.length })}` : openCount

  const filtersBar = (
    <div className="task-filters" role="group" aria-label={m("filters")}>
      <PillSelect
        label={t("tasks.filter.channel")}
        lead={`${t("tasks.filter.channel")}:`}
        options={channels}
        value={filters.channel ?? ""}
        onChange={(id) => p.setFilters({ ...filters, channel: id || null })}
      />
      <PillSelect
        label={t("tasks.filter.agent")}
        lead={`${t("tasks.filter.agent")}:`}
        options={agents}
        value={filters.agent ?? ""}
        onChange={(id) => p.setFilters({ ...filters, agent: id || null })}
      />
      <span className="task-count">{count}</span>
      <Segmented
        label={t("tasks.view.name")}
        options={[
          { id: "list", label: t("tasks.view.list") },
          { id: "board", label: t("tasks.view.board") }
        ]}
        value={view}
        onChange={(id) => p.setView(id as (typeof VIEWS)[number])}
      />
    </div>
  )

  const showSuggestions = today && p.suggestions.length > 0
  const suggestionsBlock = showSuggestions ? <Suggestions suggestions={p.suggestions} failed={p.suggestFailed} onStart={p.onStartSuggestion} onHide={p.onHideSuggestion} now={now} /> : null
  const nothing = open.length === 0 && (tab === "today" || closed.length === 0)

  let list
  if (board) {
    list = (
      <Board
        open={open}
        closed={closed}
        crew={crew}
        onOpen={p.onOpen}
        onClose={p.onClose}
        onNewPlanned={() => p.onNew(false)}
        onSeeAll={p.onSeeAll}
      />
    )
  } else if (nothing && !showSuggestions) {
    list = (
      <div className="task-center">
        <p className="task-empty-title">{t("tasks.empty")}</p>
        <p className="task-row-meta">{t("tasks.emptyDesc")}</p>
        {p.newButton("tasks-empty-new")}
      </div>
    )
  } else {
    const groups: { state: TaskState; tasks: typeof open }[] = OPEN.map((state) => ({ state, tasks: open.filter((o) => o.state === state) }))
    list = (
      <div className="task-groups">
        {groups
          .filter((g) => g.tasks.length > 0)
          .map((g) => (
            <Group key={g.state} title={t(`tasks.group.${g.state}`)} count={g.tasks.length} note={g.state === "yours" ? t("tasks.yoursNote") : undefined}>
              <ul className="task-rows">
                {g.tasks.map(({ task, state }) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    state={state}
                    crew={crew}
                    onOpen={p.onOpen}
                    onStart={p.onStart}
                    onDone={(x) => p.onClose(x, "done")}
                  />
                ))}
              </ul>
            </Group>
          ))}
        {tab === "all" && closed.length > 0 && (
          <Group title={t("tasks.group.done")} count={closed.length}>
            <ul className="task-rows">
              {closed.map((task) => (
                <TaskRow key={task.id} task={task} state="done" crew={crew} onOpen={p.onOpen} />
              ))}
            </ul>
          </Group>
        )}
      </div>
    )
  }

  return (
    <div className={`task-panel${board ? " task-panel-board" : ""}`}>
      {filtersBar}
      {p.updateFailed && (
        <p className="task-problem" role="alert">
          {m("updateFailed")}
        </p>
      )}
      <div className="task-body">
        {list}
        {suggestionsBlock}
      </div>
    </div>
  )
}

/** Agendados: the routines that will run, soonest first, with their next run. */
function Scheduled({ data, onOpen }: { data: TasksData; onOpen: (chatId: string) => void }) {
  const routines = data.routines.filter((r) => r.enabled).sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity))
  if (routines.length === 0) {
    return (
      <div className="task-center">
        <p className="task-empty-title">{t("tasks.scheduledEmpty")}</p>
      </div>
    )
  }
  const now = Date.now()
  return (
    <div className="task-body">
      <ul className="task-rows">
        {routines.map((r) => (
          <li key={r.id} className="task-row">
            <button type="button" className="task-row-main" onClick={() => onOpen(r.chatId)}>
              <Face agents={data.agents} id={r.agentId} />
              <span className="task-row-text">
                <span className="task-row-title">{r.name}</span>
                <span className="task-row-meta">
                  {agentName(data.agents, r.agentId)} · {r.nextRunAt == null ? t("tasks.noNext") : t("tasks.nextRun", { when: time(r.nextRunAt, now) })}
                </span>
              </span>
              <AlarmClock size={16} strokeWidth={1.6} aria-hidden className="task-clock" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

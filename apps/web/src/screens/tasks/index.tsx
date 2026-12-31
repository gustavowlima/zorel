// Tarefas (spec 030 T011, 027 design): every task by its live state. Tabs Hoje (open tasks), Todas (plus the ones closed
// in the last 7 days), Agendados (routines with their next run) and Sugestões (from your activity); Lista or Quadro (remembered); filters by channel and
// agent. The live state is derived (rules.ts), so it moves with the statuses and approvals; closing is the only write
// (PATCH /api/tasks/:id), and the engine's "tasks" change brings it back.
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, ContextMenu, EmptyState, IconButton, ListGroup, Menu, Page, Presence, Segmented, cx, listRowsStyles, type MenuProps, type SelectOption } from "@zorel/ui"
import { Loaded } from "../../components/loaded"
import { Toast } from "../toast"
import { Clock, Filter, Hash, People, Person, Plus } from "@zorel/icons"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { usePhone } from "../../shell/phone-nav"
import { useScreenSearch } from "../../shell/screen-search"
import { useShortcut } from "../../shell/shortcuts"
import { ACTIVE_TOOL, PageControls, TopBar } from "../../shell/top-bar"
import { time } from "../agenda/format"
import { Board } from "./board"
import { useLive, useSuggestions, useTasksData, type TasksData } from "./data"
import { m } from "./messages"
import { NewTaskDialog } from "./new-task-dialog"
import { usePref } from "./prefs"
import { callable, GROUPS, inGroup, keeps, lastUsed, recentlyClosed, stateOf, suggestionExpired, workChat, type Filters, type TaskState } from "./rules"
import { SuggestInvite } from "./suggest-invite"
import { Suggestions } from "./suggestions"
import { agentName, Face, ROW, ROW_MAIN, RowText, TaskRow, type Crew } from "./task-row"
import { TaskDrawer } from "./task-drawer"
import { canStart, taskEntries, taskIcon, type TaskMenuProps } from "./task-menu"
import type { Task } from "./types"

/** How long the "task created" notice stays. */
const CREATED_TOAST_MS = 6000

type Tab = "today" | "all" | "scheduled" | "suggestions"
const TABS: readonly Tab[] = ["today", "all", "scheduled", "suggestions"]
const VIEWS = ["list", "board"] as const
const GROUP_NAME = { you: "groupYou", doing: "groupDoing", todo: "groupTodo" } as const

export default function Tasks() {
  const navigate = useNavigate()
  const data = useTasksData()
  const { statuses, approvals, running } = useLive()
  const suggestions = useSuggestions()
  const [tab, setTab] = useState<Tab>("today")
  const [chosenView, setView] = usePref<(typeof VIEWS)[number]>("zorel.tasksView", VIEWS, "list")
  const phone = usePhone()
  const view = phone ? "list" : chosenView // a board needs its columns side by side
  const [filters, setFilters] = useState<Filters>({ channel: null, agent: null })
  const [query, setQuery] = useState("")
  const searching = tab === "today" || tab === "all"
  const search = useScreenSearch({ label: m("searchTasks"), value: query, onChange: setQuery, enabled: searching })
  const [doneOpen, setDoneOpen] = useState(false)
  const [dialog, setDialog] = useState<{ start: boolean } | null>(null)
  const [created, setCreated] = useState<{ task: Task; n: number } | null>(null)
  const [suggestFailed, setSuggestFailed] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [updateFailed, setUpdateFailed] = useState(false)
  const [menu, setMenu] = useState<{ task: Task; state: TaskState; at: { x: number; y: number } } | null>(null)
  const [deleting, setDeleting] = useState<Task | null>(null)

  // The task open beside the list lives in the address, so Back from its chat finds it open.
  const [params, setParams] = useSearchParams()
  const openId = params.get("task")
  const see = (id: string | null) => setParams(id ? { task: id } : {}, { replace: true })

  const open = useCallback((chatId: string) => navigate(`/chat/${encodeURIComponent(chatId)}`), [navigate])

  // N: Nova tarefa. The library skips it inside a field; a dialog of the shell (not this screen's state) is checked by hand.
  useShortcut("newTask", () => {
    if (!document.querySelector('[role="dialog"]')) setDialog({ start: true })
  }, { enabled: dialog === null })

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
  const remove = (task: Task) => {
    setCreated((c) => (c?.task.id === task.id ? null : c)) // its notice would offer to start it
    void write(engine.tasks.remove(task.id))
  }
  const act = (task: Task, id: string) => {
    if (id === "chat") open(workChat(task))
    else if (id === "start") void start(task)
    else if (id === "done" || id === "reopen") void close(task, id === "done" ? "done" : null)
    else if (id === "delete") setDeleting(task)
  }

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

  const newButton = (id?: string, variant: "primary" | "secondary" = "primary") => (
    <Button variant={variant} id={id} onPress={() => setDialog({ start: true })}>
      <Plus size={16} aria-hidden />
      {t("tasks.new.button")}
    </Button>
  )

  const shownSuggestions = suggestions.state.kind === "ready" ? suggestions.state.data.filter((s) => !hidden.has(s.id) && !suggestionExpired(s, Date.now())) : []
  const tabLabel = (id: Tab) => (id === "suggestions" && shownSuggestions.length > 0 ? `${t("tasks.tabs.suggestions")} (${shownSuggestions.length})` : t(`tasks.tabs.${id}`))

  const body = (
    <Loaded resource={data.state} reload={reload} failedDetail={t("common.loadFailedHint")}>
      {(d) => (
        <TasksBoard
          data={d}
          statuses={statuses}
          approvals={approvals}
          running={running}
          tab={tab}
          view={view}
          filters={{ ...filters, query }}
          doneOpen={doneOpen}
          onToggleDone={() => setDoneOpen((open) => !open)}
          setFilters={setFilters}
          setView={setView}
          suggestions={shownSuggestions}
          suggestFailed={suggestFailed}
          updateFailed={updateFailed}
          openId={openId}
          onSee={(task) => see(task.id)}
          onOpen={open}
          onClose={close}
          onStart={start}
          onMenu={(task, state, at) => setMenu({ task, state, at })}
          onAction={act}
          onNew={(startNow) => setDialog({ start: startNow })}
          onSeeAll={(done) => {
            if (done) {
              setTab("all")
              setDoneOpen(true)
            }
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
  const seen = ready && openId ? [...ready.open, ...ready.closed].find((task) => task.id === openId) : undefined
  const card = ready && seen && (
    <TaskDrawer key={seen.id} dialog={!phone} task={seen} state={stateOf(seen, approvals, statuses, running)} crew={{ agents: ready.agents, statuses, running }} subs={seen.taskChatId ? [...ready.open, ...ready.closed].filter((task) => task.chatId === seen.taskChatId && task.kind !== "review" && task.closed !== "dropped") : []} onAction={act} onOpen={open} onClose={() => see(null)} />
  )
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <TopBar title={t("tasks.title")}>
        {search.button}
        {/* biome-ignore lint/a11y/useValidAriaRole: `role` is Segmented's own variant prop ("tabs" picks the tab-strip rendering), not an ARIA role attribute. */}
        <Segmented role="tabs" label={t("tasks.title")} options={TABS.map((id) => ({ id, label: tabLabel(id) }))} value={tab} onChange={(id) => setTab(id as Tab)} />
        {/* A task open and not started has its own blue Start: this one steps back. */}
        {newButton("tasks-new", seen && canStart(seen, stateOf(seen, approvals, statuses, running)) ? "secondary" : "primary")}
      </TopBar>
      {search.bar}
      <div className="@container relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{body}</div>
        <Presence show={phone && seen !== undefined}>{phone && card}</Presence>
      </div>
      {!phone && card}
      {created && (
        <Toast className="absolute bottom-6 left-1/2 -translate-x-1/2 gap-4 p-2 pl-4">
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
        </Toast>
      )}
      {menu && (
        <ContextMenu at={menu.at} label={m("menuLabel")} entries={taskEntries(menu.task, menu.state)} iconOf={taskIcon} onAction={(id) => act(menu.task, id)} onClose={() => setMenu(null)} />
      )}
      {deleting && (
        <ConfirmDialog
          title={m("deleteTitle")}
          body={m("deleteBody", { title: deleting.title })}
          action={t("common.delete")}
          cancel={t("common.cancel")}
          isOpen
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null)
            remove(deleting)
          }}
        />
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

interface BoardProps extends TaskMenuProps {
  data: TasksData
  statuses: Crew["statuses"]
  approvals: Parameters<typeof stateOf>[1]
  running: Crew["running"]
  tab: Tab
  view: (typeof VIEWS)[number]
  filters: Filters
  doneOpen: boolean
  onToggleDone: () => void
  setFilters: (f: Filters) => void
  setView: (v: (typeof VIEWS)[number]) => void
  suggestions: Parameters<typeof Suggestions>[0]["suggestions"]
  suggestFailed: boolean
  updateFailed: boolean
  openId: string | null
  onSee: (task: Task) => void
  onOpen: (chatId: string) => void
  onClose: (task: Task, closed: "done" | null) => void
  onStart: (task: Task) => void
  onNew: (start: boolean) => void
  onSeeAll: (done: boolean) => void
  onStartSuggestion: (id: string) => void
  onHideSuggestion: (id: string) => void
  newButton: (id?: string, variant?: "primary" | "secondary") => ReactNode
}

function TasksBoard(p: BoardProps) {
  const { data, tab, view, filters } = p
  const crew: Crew = { agents: data.agents, statuses: p.statuses, running: p.running }
  const now = Date.now()
  const today = tab === "today"

  const open = useMemo(
    () => data.open.filter((task) => keeps(task, filters)).map((task) => ({ task, state: stateOf(task, p.approvals, p.statuses, p.running) })),
    [data.open, filters, p.approvals, p.statuses, p.running]
  )
  const closed = useMemo(() => recentlyClosed(data.closed, now).filter((task) => keeps(task, filters)), [data.closed, filters, now])

  if (tab === "scheduled") return <Scheduled data={data} onOpen={p.onOpen} />
  if (tab === "suggestions") {
    if (p.suggestions.length === 0) return <EmptyState scene="tasks" title={t("tasks.suggestionsEmpty")} />
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Page list>
          <Suggestions suggestions={p.suggestions} failed={p.suggestFailed} onStart={p.onStartSuggestion} onHide={p.onHideSuggestion} now={now} />
        </Page>
      </div>
    )
  }

  const board = view === "board"
  const everyone = { id: "", label: t("tasks.filter.everyone") }
  const channels: SelectOption[] = [everyone]
  const agents: SelectOption[] = [everyone]
  for (const task of [...data.open, ...data.closed]) {
    if (!channels.some((o) => o.id === task.chatId)) channels.push({ id: task.chatId, label: task.chatTitle })
    if (!agents.some((o) => o.id === task.agentId)) agents.push({ id: task.agentId, label: agentName(data.agents, task.agentId), mark: <Face agents={data.agents} id={task.agentId} size={16} /> })
  }
  const filtered = filters.channel !== null || filters.agent !== null
  const section = (label: string, prefix: string, options: SelectOption[], chosen: string | null): MenuProps["items"] => [
    { type: "section", label },
    ...options.map((o) => ({ id: `${prefix}:${o.id}`, label: o.label, checked: o.id === (chosen ?? "") }))
  ]
  const controls = (
    <PageControls>
      <Menu
        trigger={<IconButton className={ACTIVE_TOOL} icon={Filter} label={m("filters")} data-active={filtered || undefined} />}
        items={[...section(t("tasks.filter.channel"), "channel", channels, filters.channel), { type: "separator" }, ...section(t("tasks.filter.agent"), "agent", agents, filters.agent)]}
        lead="icon"
        iconOf={(id) => (id.startsWith("channel:") ? Hash : id === "agent:" ? People : Person)}
        onAction={(id) => {
          const [kind, ...rest] = id.split(":")
          p.setFilters({ ...filters, [kind === "agent" ? "agent" : "channel"]: rest.join(":") || null })
        }}
      />
      <Segmented
        className="phone:hidden"
        label={t("tasks.view.name")}
        options={[
          { id: "list", label: t("tasks.view.list") },
          { id: "board", label: t("tasks.view.board") }
        ]}
        value={view}
        onChange={(id) => p.setView(id as (typeof VIEWS)[number])}
      />
    </PageControls>
  )

  const nothing = open.length === 0 && (today || closed.length === 0)
  const searched = !!filters.query?.trim()

  const failed = p.updateFailed && (
    <p className="m-0 text-small text-danger" role="alert">
      {m("updateFailed")}
    </p>
  )

  if (board) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {controls}
        {failed && <div className="px-(--page-pad) pt-3">{failed}</div>}
        <Board open={open} closed={closed} crew={crew} openId={p.openId} onSee={p.onSee} onClose={p.onClose} onNewPlanned={() => p.onNew(false)} onSeeAll={p.onSeeAll} onMenu={p.onMenu} onAction={p.onAction} />
      </div>
    )
  }

  const row = { crew, openId: p.openId, onSee: p.onSee, onOpen: p.onOpen, onMenu: p.onMenu, onAction: p.onAction }
  return (
    <div className="zr-fade-end min-h-0 min-w-0 flex-1 overflow-y-auto">
      {controls}
      <Page list className="phone:pt-0">
        {failed}
        {nothing &&
          (searched ? (
            <EmptyState scene="tasks" title={m("noMatch")} />
          ) : (
            <EmptyState scene="tasks" title={t("tasks.empty")} hint={t("tasks.emptyDesc")} action={p.newButton("tasks-empty-new", "secondary")} />
          ))}
        {GROUPS.map(({ id, states }) => {
          const tasks = inGroup(open, states)
          if (tasks.length === 0) return null
          return (
            <ListGroup key={id} title={m(GROUP_NAME[id])} count={tasks.length}>
              <ul className={listRowsStyles}>
                {tasks.map(({ task, state }, at) => (
                  <TaskRow key={task.id} task={task} state={state} lead={id === "you" && at === 0} onStart={p.onStart} {...row} />
                ))}
              </ul>
            </ListGroup>
          )
        })}
        {tab === "all" && closed.length > 0 && (
          // A search opens the closed ones too: a match folded away would read as none.
          <ListGroup title={t("tasks.group.done")} count={closed.length} open={p.doneOpen || searched} onToggle={p.onToggleDone}>
            <ul className={listRowsStyles}>
              {closed.map((task) => (
                <TaskRow key={task.id} task={task} state="done" {...row} />
              ))}
            </ul>
          </ListGroup>
        )}
        {today && <SuggestInvite />}
      </Page>
    </div>
  )
}

/** Agendados: the routines that will run, soonest first, with their next run. */
function Scheduled({ data, onOpen }: { data: TasksData; onOpen: (chatId: string) => void }) {
  const routines = data.routines.filter((r) => r.enabled).sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity))
  if (routines.length === 0) {
    return (
      <EmptyState scene="agenda" title={t("tasks.scheduledEmpty")} />
    )
  }
  const now = Date.now()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
     <Page list>
      <ul className={cx(listRowsStyles, "overflow-hidden rounded-block border border-border bg-surface")}>
        {routines.map((r) => (
          <li key={r.id} className={ROW}>
            <button type="button" className={ROW_MAIN} onClick={() => onOpen(r.chatId)}>
              <Face agents={data.agents} id={r.agentId} size={32} />
              <RowText title={r.name} meta={`${agentName(data.agents, r.agentId)} · ${r.nextRunAt == null ? t("tasks.noNext") : t("tasks.nextRun", { when: time(r.nextRunAt, now) })}`} />
              <Clock size={16} aria-hidden className="flex-none text-fg-muted" />
            </button>
          </li>
        ))}
      </ul>
     </Page>
    </div>
  )
}

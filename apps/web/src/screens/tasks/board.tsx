// One column per group (rules.ts), each a filled lane whose header says what it holds and how many. A card says how the task
// stands (its mark), what it is and where, then who has it and how far along. Columns follow live task states; dragging between Done and the open columns closes or reopens a task.
import { formatAge, t } from "@zorel/i18n"
import { Button, IconButton, Spinner, cx, itemEvents, startDrag } from "@zorel/ui"
import { Ban, Bolt, Clock, ErrorIcon, Eye, Grip, ListCheck, Person, Plus, Success, Warning, type ZIcon } from "@zorel/icons"
import { useEffect, useId, useState, type DragEvent } from "react"
import { FadeScroll } from "../../components/fade-scroll"
import "../motion.css"
import { m } from "./messages"
import { columnTakes, COLUMN_CAP, dropOn, GROUPS, inGroup, type GroupId, type TaskState } from "./rules"
import { agentName, detail, Face, STATE_TONE, where, type Crew } from "./task-row"
import { menuAnywhere, TaskMore, type TaskMenuProps } from "./task-menu"
import type { Task } from "./types"

const GROUP_ICON: Record<GroupId, readonly [ZIcon, string]> = { you: [Person, "text-warning"], doing: [Bolt, "text-success"], todo: [Clock, "text-fg-muted"], done: [Success, "text-success"] }

/** How a task stands, before its title: the one mark of a card that has a colour. */
const STATE_ICON: Record<Exclude<TaskState, "working">, ZIcon> = { needs: Warning, blocked: ErrorIcon, yours: Eye, waiting: Clock, queued: Clock, done: Success }

function StateMark({ task, state }: { task: Task; state: TaskState }) {
  if (state === "working") return <Spinner label={t("tasks.state.working")} className="border-t-success!" />
  const Icon = task.closed === "dropped" ? Ban : STATE_ICON[state]
  return <Icon size={16} role="img" aria-label={t(`tasks.state.${state}`)} />
}

const GROUP_NAME = { you: "groupYou", doing: "groupDoing", todo: "groupTodo" } as const

/** How long the "columns move by themselves" hint stays after a refused drop. */
const REFUSED_HINT_MS = 4000

export interface BoardProps extends TaskMenuProps {
  /** Open tasks with their live state, filtered. */
  open: { task: Task; state: TaskState }[]
  closed: Task[]
  crew: Crew
  /** The task open beside the board. */
  openId: string | null
  onSee: (task: Task) => void
  onClose: (task: Task, closed: "done" | null) => void
  /** A planned task by hand: the To do column's "+". */
  onNewPlanned: () => void
  /** "See all": the list (Todas when it is Done's). */
  onSeeAll: (done: boolean) => void
}

interface Dragged {
  id: string
  closed: boolean
}

export function Board({ open, closed, crew, openId, onSee, onClose, onNewPlanned, onSeeAll, onMenu, onAction }: BoardProps) {
  const hint = useId()
  const [drag, setDrag] = useState<Dragged | null>(null)
  const [refused, setRefused] = useState<string | null>(null)

  useEffect(() => {
    if (!refused) return
    const timer = setTimeout(() => setRefused(null), REFUSED_HINT_MS)
    return () => clearTimeout(timer)
  }, [refused])

  const drop = (done: boolean) => (event: DragEvent) => {
    event.preventDefault()
    const id = event.dataTransfer.getData("text/plain") || drag?.id
    const from = drag
    setDrag(null)
    if (!id || !from) return
    const effect = dropOn(from.closed, done)
    if (effect === "close" || effect === "reopen") {
      const task = [...open.map((o) => o.task), ...closed].find((x) => x.id === id)
      if (task) onClose(task, effect === "close" ? "done" : null)
    } else if (effect === "refuse") setRefused(id)
  }

  const columns: { id: GroupId; title: string; tasks: { task: Task; state: TaskState }[] }[] = [
    ...GROUPS.map(({ id, states }) => ({ id, title: m(GROUP_NAME[id]), tasks: inGroup(open, states) })),
    { id: "done", title: t("tasks.group.done"), tasks: closed.map((task) => ({ task, state: "done" as const })) }
  ]

  return (
    <div className="relative flex min-h-80 min-w-0 flex-1 flex-col">
      <p id={hint} className={refused || drag ? "pointer-events-none absolute bottom-6 left-1/2 z-10 m-0 -translate-x-1/2 rounded-control border border-border-floating bg-float px-3.5 py-2 text-small whitespace-nowrap text-fg-secondary shadow-float" : "sr-only"}>
        <span role="status">
          {refused ? t("tasks.dropRefused") : drag ? m(drag.closed ? "reopenHint" : "dragHandle") : m("boardHint")}
        </span>
      </p>
      <FadeScroll axis="x" bar={false} className="min-h-0 flex-1" inner="flex h-full min-w-max items-stretch gap-3 px-(--page-pad) pt-3 pb-(--page-pad)" role="group" aria-label={t("tasks.view.board")} aria-describedby={hint}>
        {columns.map(({ id, title, tasks }) => {
          const done = id === "done"
          const takes = drag ? columnTakes(drag.closed, done) : null
          const [GroupIcon, tone] = GROUP_ICON[id]
          return (
            <section
              key={id}
              className="flex min-h-0 w-68 flex-1 flex-col overflow-hidden rounded-card bg-field -outline-offset-1 transition-opacity duration-(--dur-fast) data-[drop=dim]:opacity-50 data-[drop=takes]:outline-1 data-[drop=takes]:outline-border-strong data-[drop=takes]:outline-dashed motion-reduce:transition-none"
              data-drop={takes === null ? undefined : takes ? "takes" : "dim"}
              aria-label={title}
              data-testid={`tasks-col-${id}`}
              onDragOver={(event) => drag && event.preventDefault()}
              onDrop={drop(done)}
            >
              <header className="flex h-11 flex-none items-center gap-2 pr-2 pl-3.5">
                <GroupIcon size={16} aria-hidden className={cx("flex-none", tasks.length ? tone : "text-fg-dim")} />
                <h2 className="m-0 min-w-0 truncate text-body-sm leading-small font-semibold">{title}</h2>
                <span className="min-w-5.5 flex-none rounded-full bg-control px-1.5 text-center text-label leading-5 text-fg-muted tabular-nums">{tasks.length}</span>
                {id === "todo" && <IconButton icon={Plus} label={t("tasks.new.addQueued")} size="sm" className="ml-auto" onPress={onNewPlanned} />}
              </header>
              <FadeScroll bar={false} className="min-h-0 flex-1" inner="flex flex-col gap-1.5 px-1.5 pb-1.5">
                {tasks.slice(0, COLUMN_CAP).map(({ task, state: s }) => {
                  const activity = detail(task, s, crew)
                  const assignee = agentName(crew.agents, task.agentId)
                  const word = s === "needs" ? m("needsWord") : s === "blocked" ? t("tasks.state.blocked").toLowerCase() : s === "yours" ? m("forReview") : s === "queued" ? formatAge(task.createdAt) : activity
                  const checks = task.closed ? [] : (task.checks ?? [])
                  const facts = [assignee, activity, where(task, crew)].filter(Boolean).join(" · ")
                  const menu = (x: number, y: number) => onMenu(task, s, { x, y })
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: right-click only, for the whole card; the button inside opens the same menu by keyboard.
                    <div
                      key={task.id}
                      className={cx("group relative flex-none rounded-card border border-border bg-surface transition-colors duration-(--dur-fast) hover:border-border-strong data-[back]:animate-[slide-back_220ms_ease-out] motion-reduce:data-[back]:animate-none")}
                      data-back={refused === task.id ? "" : undefined}
                      data-testid={`task-card-${task.id}`}
                      onContextMenu={menuAnywhere(menu)}
                    >
                      <button type="button" className="flex w-full cursor-default flex-col gap-0.5 rounded-card border-0 bg-transparent p-3 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover focus-visible:bg-hover active:bg-select aria-[current]:bg-hover motion-reduce:transition-none" aria-current={openId === task.id || undefined} {...itemEvents(() => onSee(task), menu)}>
                        <span className="flex w-full items-start gap-2.5 pr-5">
                          <span className={cx("grid h-5 w-4 flex-none place-items-center", s === "done" && task.closed !== "dropped" ? "text-success" : STATE_TONE[s])}><StateMark task={task} state={s} /></span>
                          <span className={cx("line-clamp-2 min-w-0 text-body leading-body font-medium wrap-anywhere", done && "text-fg-secondary")} title={task.title}>{task.title}</span>
                        </span>
                        <span className="w-full truncate pl-6.5 text-small leading-small text-fg-muted" title={facts}># {task.chatTitle}</span>
                        <span className="mt-1 flex h-5 w-full min-w-0 items-center gap-2 pl-6.5 text-small leading-small text-fg-muted">
                          <Face agents={crew.agents} id={task.agentId} size={20} />
                          <span className="min-w-0 flex-1 truncate text-fg-secondary">{assignee}</span>
                          <span className="flex max-w-3/5 min-w-0 flex-none items-center gap-2 transition-opacity duration-(--dur-fast) group-hover:opacity-0 group-focus-within:opacity-0">
                            {checks.length > 0 && <span className="flex flex-none items-center gap-1 tabular-nums" title={m("proven", { done: checks.filter((c) => c.proof).length, total: checks.length })}><ListCheck size={16} aria-hidden />{checks.filter((c) => c.proof).length}/{checks.length}</span>}
                            {word && <span className={cx("truncate", STATE_TONE[s])}>{word}</span>}
                          </span>
                        </span>
                      </button>
                      <span className="absolute top-2 right-1.5 flex opacity-0 transition-opacity duration-(--dur-fast) group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100">
                        <TaskMore task={task} state={s} onAction={onAction} />
                      </span>
                      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drag handle; the menu closes and reopens by keyboard. */}
                      <span
                        aria-hidden
                        title={m(done ? "reopenHint" : "dragHandle")}
                        className="absolute right-1.5 bottom-2 grid size-(--control-h-xs) cursor-grab place-items-center rounded-control text-fg-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-hover hover:text-fg active:cursor-grabbing touch:opacity-100"
                        draggable
                        onDragStart={(event) => {
                          startDrag(event, { data: task.id, label: task.title, image: event.currentTarget.parentElement })
                          setRefused(null)
                          setDrag({ id: task.id, closed: done })
                        }}
                        onDragEnd={() => setDrag(null)}
                      >
                        <Grip size={16} className="pointer-events-none" />
                      </span>
                    </div>
                  )
                })}
                {tasks.length === 0 && <p className="m-0 grid h-16 place-items-center text-small text-fg-dim">{t("tasks.columnEmpty")}</p>}
                {tasks.length > COLUMN_CAP && (
                  <Button variant="ghost" size="sm" onPress={() => onSeeAll(done)}>
                    {t("tasks.seeAll")}
                  </Button>
                )}
              </FadeScroll>
            </section>
          )
        })}
      </FadeScroll>
    </div>
  )
}

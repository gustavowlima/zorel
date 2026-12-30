// Columns without boxes, one per group (rules.ts). They follow live task states; dragging between Done and the open columns closes or reopens a task.
import { t } from "@zorel/i18n"
import { Button, IconButton, Spinner, cx, itemEvents } from "@zorel/ui"
import { Grip, Plus } from "@zorel/icons"
import { useEffect, useId, useState, type DragEvent } from "react"
import "../motion.css"
import { m } from "./messages"
import { columnTakes, COLUMN_CAP, dropOn, GROUPS, inGroup, type GroupId, type TaskState } from "./rules"
import { agentName, detail, Face, STATE_TONE, where, type Crew } from "./task-row"
import { menuAnywhere, TaskMore, type TaskMenuProps } from "./task-menu"
import type { Task } from "./types"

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
    <div className="flex min-h-80 min-w-0 flex-1 flex-col gap-4">
      <p id={hint} className="m-0 text-small text-fg-muted">
        <span role="status">
          {refused ? t("tasks.dropRefused") : drag ? m(drag.closed ? "reopenHint" : "dragHandle") : m("boardHint")}
        </span>
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names the board. */}
      <div className="flex min-h-0 flex-1 items-stretch gap-6 overflow-x-auto" role="group" aria-label={t("tasks.view.board")} aria-describedby={hint}>
        {columns.map(({ id, title, tasks }) => {
          const done = id === "done"
          const takes = drag ? columnTakes(drag.closed, done) : null
          return (
            <section
              key={id}
              className="flex min-h-0 w-60 shrink-0 grow basis-0 flex-col gap-3 rounded-card outline-offset-4 transition-opacity duration-(--dur-fast) data-[drop=dim]:opacity-50 data-[drop=takes]:outline-1 data-[drop=takes]:outline-border-strong data-[drop=takes]:outline-dashed motion-reduce:transition-none"
              data-drop={takes === null ? undefined : takes ? "takes" : "dim"}
              aria-label={title}
              data-testid={`tasks-col-${id}`}
              onDragOver={(event) => drag && event.preventDefault()}
              onDrop={drop(done)}
            >
              <header className="flex min-h-(--control-h-sm) flex-none items-center gap-2">
                <h2 className="m-0 min-w-0 truncate text-body leading-body font-semibold">{title}</h2>
                <span className="flex-none text-small text-fg-muted tabular-nums">{tasks.length}</span>
                {id === "todo" && <IconButton icon={Plus} label={t("tasks.new.addQueued")} size="sm" className="ml-auto" onPress={onNewPlanned} />}
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {tasks.slice(0, COLUMN_CAP).map(({ task, state: s }, at) => {
                  const activity = detail(task, s, crew)
                  const assignee = agentName(crew.agents, task.agentId)
                  const word = s === "needs" ? m("needsWord") : s === "blocked" ? t("tasks.state.blocked").toLowerCase() : s === "yours" ? m("forReview") : null
                  const facts = [assignee, activity, where(task, crew)].filter(Boolean).join(" · ")
                  const menu = (x: number, y: number) => onMenu(task, s, { x, y })
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: right-click only, for the whole card; the button inside opens the same menu by keyboard.
                    <div
                      key={task.id}
                      className={cx("group relative flex-none rounded-card border border-border bg-surface data-[back]:animate-[slide-back_220ms_ease-out] motion-reduce:data-[back]:animate-none", id === "you" && at === 0 && "before:absolute before:top-3 before:bottom-3 before:left-0 before:w-0.5 before:rounded-r-full before:bg-warning")}
                      data-back={refused === task.id ? "" : undefined}
                      data-testid={`task-card-${task.id}`}
                      onContextMenu={menuAnywhere(menu)}
                    >
                      <button type="button" className="flex w-full cursor-default flex-col gap-2 rounded-card border-0 bg-transparent p-4 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover focus-visible:bg-hover active:bg-select aria-[current]:bg-hover motion-reduce:transition-none" aria-current={openId === task.id || undefined} {...itemEvents(() => onSee(task), menu)}>
                        <span className="line-clamp-3 max-w-full pr-6 text-body leading-body font-medium wrap-anywhere" title={task.title}>{task.title}</span>
                        <span className="flex w-full min-w-0 items-center gap-2 pr-6 text-small leading-small text-fg-muted" title={facts}>
                          <Face agents={crew.agents} id={task.agentId} size={16} />
                          <span className="truncate">
                            {assignee}
                            {word && <> · <span className={STATE_TONE[s]}>{word}</span></>}
                            {[activity, where(task, crew)].filter(Boolean).map((part) => ` · ${part}`)}
                          </span>
                        </span>
                      </button>
                      <span className="absolute top-2.5 right-2 flex items-center gap-1">
                        {s === "working" && <span aria-hidden className="inline-flex"><Spinner label={t("tasks.state.working")} className="border-t-success!" /></span>}
                        <TaskMore task={task} state={s} onAction={onAction} />
                      </span>
                      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drag handle; the menu closes and reopens by keyboard. */}
                      <span
                        aria-hidden
                        title={m(done ? "reopenHint" : "dragHandle")}
                        className="absolute right-2 bottom-2.5 grid size-(--control-h-xs) cursor-grab place-items-center rounded-control text-fg-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-hover hover:text-fg active:cursor-grabbing touch:opacity-100"
                        draggable
                        onDragStart={(event) => {
                          const handle = event.currentTarget
                          const card = handle.parentElement
                          if (card) event.dataTransfer.setDragImage(card, handle.offsetLeft + handle.offsetWidth / 2, handle.offsetTop + handle.offsetHeight / 2)
                          event.dataTransfer.setData("text/plain", task.id)
                          event.dataTransfer.effectAllowed = "move"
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
                {tasks.length === 0 && <p className="m-0 text-small text-fg-muted">{t("tasks.columnEmpty")}</p>}
                {tasks.length > COLUMN_CAP && (
                  <Button variant="ghost" size="sm" onPress={() => onSeeAll(done)}>
                    {t("tasks.seeAll")}
                  </Button>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

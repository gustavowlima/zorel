// The open columns follow live task states. Dragging between Done and the open columns closes or reopens a task.
import { t } from "@zorel/i18n"
import { Button, IconButton, cx, itemEvents } from "@zorel/ui"
import { Check, Grip, Info, Plus, RotateLeft } from "@zorel/icons"
import { useEffect, useId, useState, type DragEvent } from "react"
import "../motion.css"
import { m } from "./messages"
import { columnTakes, COLUMN_CAP, dropOn, OPEN, type TaskState } from "./rules"
import { agentName, Count, detail, Face, STATE_TONE, StateDot, where, type Crew } from "./task-row"
import { menuAnywhere, TaskMore, type TaskMenuProps } from "./task-menu"
import type { Task } from "./types"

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
  /** A planned task by hand: the Queued column's "+". */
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

  const columns: { state: TaskState; tasks: { task: Task; state: TaskState }[] }[] = [
    ...OPEN.map((state) => ({ state, tasks: open.filter((o) => o.state === state) })),
    { state: "done" as const, tasks: closed.map((task) => ({ task, state: "done" as const })) }
  ]

  return (
    <div className="flex min-h-80 min-w-0 flex-1 flex-col gap-3">
      <p id={hint} className="m-0 flex items-start gap-2 pr-(--page-pad) text-small text-fg-muted">
        <Info size={14} aria-hidden className="mt-0.5 shrink-0" />
        <span role="status">
          {refused ? t("tasks.dropRefused") : drag ? m(drag.closed ? "reopenHint" : "dragHandle") : m("boardHint")}
        </span>
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names the board. */}
      <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto pr-(--page-pad) pb-3" role="group" aria-label={t("tasks.view.board")} aria-describedby={hint}>
        {columns.map(({ state, tasks }) => {
          const done = state === "done"
          const takes = drag ? columnTakes(drag.closed, done) : null
          return (
            <section
              key={state}
              className="flex min-h-0 w-56 max-w-full shrink-0 grow basis-auto flex-col gap-2 rounded-card border border-border bg-canvas p-2 transition-opacity duration-(--dur-fast) data-[drop=dim]:opacity-50 data-[drop=takes]:border-dashed data-[drop=takes]:border-success motion-reduce:transition-none"
              data-drop={takes === null ? undefined : takes ? "takes" : "dim"}
              aria-label={t(`tasks.group.${state}`)}
              data-testid={`tasks-col-${state}`}
              onDragOver={(event) => drag && event.preventDefault()}
              onDrop={drop(done)}
            >
              <header className={cx("flex min-h-(--control-h-sm) flex-none items-center gap-2 px-1.5 text-small font-semibold", STATE_TONE[state])}>
                <StateDot state={state} />
                <h2 className="m-0 min-w-0 flex-1 leading-label text-fg-secondary">{t(`tasks.group.${state}`)}</h2>
                <Count className="flex-none tabular-nums">{tasks.length}</Count>
                {state === "queued" && <IconButton icon={Plus} label={t("tasks.new.addQueued")} size="sm" className="ml-auto" onPress={onNewPlanned} />}
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {tasks.slice(0, COLUMN_CAP).map(({ task, state: s }) => {
                  const activity = detail(task, s, crew)
                  const source = where(task, crew)
                  const assignee = agentName(crew.agents, task.agentId)
                  const menu = (x: number, y: number) => onMenu(task, s, { x, y })
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: right-click only, for the whole card; the button inside opens the same menu by keyboard.
                    <div
                      key={task.id}
                      className="relative flex-none rounded-tile border border-border bg-surface data-[back]:animate-[slide-back_220ms_ease-out] motion-reduce:data-[back]:animate-none"
                      data-back={refused === task.id ? "" : undefined}
                      data-testid={`task-card-${task.id}`}
                      onContextMenu={menuAnywhere(menu)}
                    >
                      <button className="flex w-full cursor-default flex-col gap-1 rounded-tile border-0 bg-transparent p-3 text-left text-inherit transition-colors duration-(--dur-fast) hover:bg-hover focus-visible:bg-hover aria-[current]:bg-hover motion-reduce:transition-none" aria-current={openId === task.id || undefined} {...itemEvents(() => onSee(task), menu)}>
                        <span className="line-clamp-2 max-w-full pr-14 text-body-sm leading-small font-semibold wrap-anywhere" title={task.title}>{task.title}</span>
                        <span className="max-w-full truncate text-small-sm leading-label text-fg-muted" title={source}>{source}</span>
                        {activity && <span className="max-w-full truncate text-small-sm leading-label text-fg-muted" title={activity}>{activity}</span>}
                        <span className="mt-1 flex w-full items-center gap-1.5 pr-7 text-small-sm text-fg-secondary">
                          <Face agents={crew.agents} id={task.agentId} size={16} />
                          <span className="truncate" title={assignee}>{assignee}</span>
                        </span>
                      </button>
                      <span className="absolute top-1.5 right-1.5 flex">
                        <IconButton
                          icon={done ? RotateLeft : Check}
                          label={done ? m("reopen") : t("tasks.markDone")}
                          size="xs"
                          iconSize={16}
                          onPress={() => onClose(task, done ? null : "done")}
                        />
                        <TaskMore task={task} state={s} onAction={onAction} />
                      </span>
                      {/* biome-ignore lint/a11y/noStaticElementInteractions: this is a pointer drag handle; the button above performs the same operation by keyboard. */}
                      <span
                        aria-hidden
                        title={m(done ? "reopenHint" : "dragHandle")}
                        className="absolute right-1.5 bottom-1.5 grid size-(--control-h-xs) cursor-grab place-items-center rounded-full text-fg-dim hover:bg-hover hover:text-fg-secondary active:cursor-grabbing"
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
                {tasks.length === 0 && <p className="m-0 rounded-tile border border-dashed border-border px-2 py-4 text-center text-small text-fg-dim">{t("tasks.columnEmpty")}</p>}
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

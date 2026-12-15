// The board (Quadro): a column per open state and Done. The columns scroll sideways as a row, each column scrolls down on
// its own, and the filters above stay pinned. Cards move only to and from Done (the live columns follow what the
// agents do): while a card is dragged the column that takes it is outlined and the others dim with "Moves by itself"; a
// drop on one of those springs the card back and shows why for a few seconds. A column draws at most 20 cards.
import { t } from "@zorel/i18n"
import { Button, IconButton, cx } from "@zorel/ui"
import { Check, Plus, RotateLeft } from "@zorel/icons"
import { useEffect, useState, type DragEvent } from "react"
import "../motion.css"
import { m } from "./messages"
import { columnTakes, COLUMN_CAP, dropOn, OPEN, workChat, type TaskState } from "./rules"
import { Count, detail, Face, STATE_TONE, StateDot, where, type Crew } from "./task-row"
import type { Task } from "./types"

/** How long the "columns move by themselves" hint stays after a refused drop. */
const REFUSED_HINT_MS = 4000
/** Columns that stay open when empty. */

export interface BoardProps {
  /** Open tasks with their live state, filtered. */
  open: { task: Task; state: TaskState }[]
  closed: Task[]
  crew: Crew
  onOpen: (chatId: string) => void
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

export function Board({ open, closed, crew, onOpen, onClose, onNewPlanned, onSeeAll }: BoardProps) {
  const [drag, setDrag] = useState<Dragged | null>(null)
  const [refused, setRefused] = useState<{ id: string; n: number } | null>(null)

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
    } else if (effect === "refuse") setRefused((r) => ({ id, n: (r?.n ?? 0) + 1 }))
  }

  const columns: { state: TaskState; tasks: { task: Task; state: TaskState }[] }[] = [
    ...OPEN.map((state) => ({ state, tasks: open.filter((o) => o.state === state) })),
    { state: "done" as const, tasks: closed.map((task) => ({ task, state: "done" as const })) }
  ]

  return (
    <div className="flex min-h-80 flex-1 flex-col gap-2">
      {refused && (
        <p className="m-0 text-small text-fg-muted" role="status">
          {t("tasks.dropRefused")}
        </p>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names the board. */}
      <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto pr-(--page-pad) pb-5.5" role="group" aria-label={t("tasks.view.board")}>
        {columns.map(({ state, tasks }) => {
          const done = state === "done"
          const takes = drag ? columnTakes(drag.closed, done) : null
          return (
            <section
              key={state}
              className="flex min-h-0 w-59 flex-none flex-col gap-2 rounded-tile outline-1 outline-transparent outline-dashed transition-opacity duration-(--dur-fast) data-[drop=dim]:opacity-50 data-[drop=takes]:outline-success motion-reduce:transition-none"
              data-drop={takes === null ? undefined : takes ? "takes" : "dim"}
              aria-label={t(`tasks.group.${state}`)}
              data-testid={`tasks-col-${state}`}
              onDragOver={(event) => drag && event.preventDefault()}
              onDrop={drop(done)}
            >
              <header className={cx("flex min-h-(--control-h-sm) flex-none items-center gap-2 px-1.5 text-small font-semibold", STATE_TONE[state])}>
                <StateDot state={state} />
                <span className="text-fg-secondary">{t(`tasks.group.${state}`)}</span>
                <Count>{tasks.length}</Count>
                {state === "queued" && <IconButton icon={Plus} label={t("tasks.new.addQueued")} size="sm" className="ml-auto" onPress={onNewPlanned} />}
                {takes === false && <span className="ml-auto font-normal">{t("tasks.movesAlone")}</span>}
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {tasks.slice(0, COLUMN_CAP).map(({ task, state: s }) => (
                  // biome-ignore lint/a11y/noStaticElementInteractions: a drag source only (pointer drag between columns); the open and close actions inside are real buttons.
                  <div
                    key={refused?.id === task.id ? `${task.id}-${refused.n}` : task.id}
                    className="relative flex-none cursor-grab rounded-tile border border-border bg-surface transition-colors duration-(--dur-fast) hover:bg-hover motion-reduce:transition-none data-[back]:animate-[slide-back_220ms_ease-out] motion-reduce:data-[back]:animate-none"
                    data-back={refused?.id === task.id ? "" : undefined}
                    data-testid={`task-card-${task.id}`}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", task.id)
                      event.dataTransfer.effectAllowed = "move"
                      setDrag({ id: task.id, closed: s === "done" })
                    }}
                    onDragEnd={() => setDrag(null)}
                  >
                    <button type="button" className="flex w-full cursor-[inherit] flex-col gap-1 rounded-tile border-0 bg-transparent px-3.5 py-3 text-left text-inherit [font:inherit]" onClick={() => onOpen(workChat(task))}>
                      <span className="mb-1 flex items-center gap-2 pr-7 text-small-sm text-fg-muted">
                        <Face agents={crew.agents} id={task.agentId} size={18} />
                        <span>{crew.agents.find((a) => a.id === task.agentId)?.name ?? t("app.name")}</span>
                      </span>
                      <span className="line-clamp-2 text-body-sm leading-small font-medium">{task.title}</span>
                      <span className="truncate text-small-sm leading-label text-fg-muted">{where(task, crew)}</span>
                      <span className={cx("flex items-center gap-1.5 truncate text-small-sm leading-label", STATE_TONE[s])}>
                        <StateDot state={s} />
                        {detail(task, s, crew) ?? t(`tasks.state.${s}`)}
                      </span>
                    </button>
                    {/* The keyboard's way to what a drag does. */}
                    <IconButton
                      icon={done ? RotateLeft : Check}
                      label={done ? m("reopen") : t("tasks.markDone")}
                      size="sm"
                      className="absolute top-2 right-2"
                      onPress={() => onClose(task, done ? null : "done")}
                    />
                  </div>
                ))}
                {tasks.length === 0 && <p className="m-0 rounded-tile border border-dashed border-border py-5 text-center text-small text-fg-dim">{t("tasks.columnEmpty")}</p>}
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

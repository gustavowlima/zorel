// The board (Quadro): a column per open state and Done. The columns scroll sideways as a row, each column scrolls down on
// its own, and the filters above stay pinned. Cards move only to and from Done (the live columns follow what the
// agents do): while a card is dragged the column that takes it is outlined and the others dim with "Moves by itself"; a
// drop on one of those springs the card back and shows why for a few seconds. A column draws at most 20 cards.
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { Check, Plus, RotateCcw } from "lucide-react"
import { useEffect, useState, type DragEvent } from "react"
import { m } from "./messages"
import { columnTakes, COLUMN_CAP, dropOn, OPEN, workChat, type TaskState } from "./rules"
import { detail, Face, StateDot, where, type Crew } from "./task-row"
import type { Task } from "./types"

/** How long the "columns move by themselves" hint stays after a refused drop. */
const REFUSED_HINT_MS = 4000
/** Columns that stay open when empty. */
const FULL: ReadonlySet<TaskState> = new Set(["queued", "done"])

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
    <div className="task-board-wrap">
      {refused && (
        <p className="task-hint" role="status">
          {t("tasks.dropRefused")}
        </p>
      )}
      <div className="task-board" role="group" aria-label={t("tasks.view.board")}>
        {columns.map(({ state, tasks }) => {
          const done = state === "done"
          const takes = drag ? columnTakes(drag.closed, done) : null
          // An empty live column folds into a slim strip (its name runs upward); Queued keeps its "+", Done its drop area.
          const folded = tasks.length === 0 && !FULL.has(state)
          return (
            <section
              key={state}
              className={`task-col task-col-${state}${folded ? " task-col-folded" : ""}${takes === true ? " task-col-takes" : ""}${takes === false ? " task-col-dim" : ""}`}
              aria-label={t(`tasks.group.${state}`)}
              data-testid={`tasks-col-${state}`}
              onDragOver={(event) => drag && event.preventDefault()}
              onDrop={drop(done)}
            >
              <header className="task-col-head">
                <StateDot state={state} />
                <span className="task-col-title">{t(`tasks.group.${state}`)}</span>
                <span className="zr-pill">{tasks.length}</span>
                {state === "queued" && <IconButton icon={Plus} label={t("tasks.new.addQueued")} size="sm" className="task-col-add" onPress={onNewPlanned} />}
                {takes === false && <span className="task-col-alone">{t("tasks.movesAlone")}</span>}
              </header>
              <div className="task-col-cards">
                {tasks.slice(0, COLUMN_CAP).map(({ task, state: s }) => (
                  <div
                    key={refused?.id === task.id ? `${task.id}-${refused.n}` : task.id}
                    className={`task-card${refused?.id === task.id ? " task-card-back" : ""}`}
                    data-testid={`task-card-${task.id}`}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", task.id)
                      event.dataTransfer.effectAllowed = "move"
                      setDrag({ id: task.id, closed: s === "done" })
                    }}
                    onDragEnd={() => setDrag(null)}
                  >
                    <button type="button" className="task-card-main" onClick={() => onOpen(workChat(task))}>
                      <span className="task-card-who">
                        <Face agents={crew.agents} id={task.agentId} size={18} />
                        <span>{crew.agents.find((a) => a.id === task.agentId)?.name ?? t("app.name")}</span>
                      </span>
                      <span className="task-card-title">{task.title}</span>
                      <span className="task-card-meta">{where(task, crew)}</span>
                      <span className={`task-card-detail task-state-${s}`}>
                        <StateDot state={s} />
                        {detail(task, s, crew) ?? t(`tasks.state.${s}`)}
                      </span>
                    </button>
                    {/* The keyboard's way to what a drag does. */}
                    <IconButton
                      icon={done ? RotateCcw : Check}
                      label={done ? m("reopen") : t("tasks.markDone")}
                      size="sm"
                      className="task-card-move"
                      onPress={() => onClose(task, done ? null : "done")}
                    />
                  </div>
                ))}
                {tasks.length === 0 && <p className="task-col-empty">{t("tasks.columnEmpty")}</p>}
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

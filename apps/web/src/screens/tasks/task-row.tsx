// A task as a row (specs 027 and 030): the assignee's face, the title, "{agent} · # {chat} · {by} · {detail}", the
// actions, and the live state as a dot and a label; also the group heading both the list and the board use.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Pill } from "@zorel/ui"
import { Check } from "lucide-react"
import type { ReactNode } from "react"
import { formatAge } from "@zorel/i18n"
import { time } from "../agenda/format"
import { workChat, type TaskState } from "./rules"
import type { Agent, ChatStatus, Task } from "./types"

export interface Crew {
  agents: readonly Agent[]
  statuses: Readonly<Record<string, ChatStatus>>
}

/** An agent's name, or Zorel's when there is none. */
export const agentName = (agents: readonly Agent[], id: string | null | undefined): string => agents.find((a) => a.id === id)?.name ?? t("app.name")

export function Face({ agents, id, size = 28 }: { agents: readonly Agent[]; id: string; size?: number }) {
  const at = agents.findIndex((a) => a.id === id)
  return <AgentFace name={agentName(agents, id)} color={agents[at]?.color ?? null} position={Math.max(at, 0)} size={size} />
}

/** What the state says about a task: its age, what the agent is doing, when it closed; null when the state says it all. */
export function detail(task: Task, state: TaskState, { statuses }: Crew, now = Date.now()): string | null {
  const details: Record<TaskState, string | null> = {
    yours: t("tasks.finished", { age: formatAge(task.updatedAt, now) }),
    queued: t("tasks.openFor", { age: formatAge(task.createdAt, now) }),
    working: statuses[workChat(task)]?.label || null,
    done: task.closedAt == null ? null : time(task.closedAt, now),
    needs: null,
    blocked: null,
    waiting: null
  }
  return details[state]
}

/** Where a task lives and who asked for it: "# {chat} · {by}". */
export function where(task: Task, { agents }: Crew): string {
  const by = task.byAgentId == null ? t("tasks.byYou") : t("tasks.by", { name: agentName(agents, task.byAgentId) })
  return `# ${task.chatTitle} · ${by}`
}

/** The line under a task's title: who does it, where, who asked, then what the state says about it. */
export function meta(task: Task, state: TaskState, crew: Crew, now = Date.now()): string {
  return [agentName(crew.agents, task.agentId), where(task, crew), detail(task, state, crew, now)].filter(Boolean).join(" · ")
}

export function StateDot({ state }: { state: TaskState }) {
  return <span className={`task-dot task-dot-${state}`} aria-hidden />
}

/** The dot and the state's name; a screen reader hears it as a status (colour never carries the meaning alone). */
function StateMark({ state }: { state: TaskState }) {
  return (
    <span className={`task-state task-state-${state}`} role="status">
      <StateDot state={state} />
      {t(`tasks.state.${state}`)}
    </span>
  )
}

/** A group's heading: the small caps title, its count in a pill, an optional note after a dot. */
export function Group({ title, count, note, children }: { title: string; count: number; note?: string; children: ReactNode }) {
  return (
    <section className="task-group" aria-label={title}>
      <header className="task-group-head">
        <span className="task-group-title">{title.toUpperCase()}</span>
        <Pill>{count}</Pill>
        {note && <span className="task-group-note">· {note}</span>}
      </header>
      {children}
    </section>
  )
}

interface RowProps {
  task: Task
  state: TaskState
  crew: Crew
  onOpen: (chatId: string) => void
  /** Planned task: starts it. Absent: no Start button. */
  onStart?: (task: Task) => void
  onDone?: (task: Task) => void
}

/** A task's row: a click opens the chat its work happens in. Actions sit before the state's mark. */
export function TaskRow({ task, state, crew, onOpen, onStart, onDone }: RowProps) {
  const chat = workChat(task)
  return (
    <li className="task-row" data-testid={`task-row-${task.id}`}>
      <button type="button" className="task-row-main" onClick={() => onOpen(chat)}>
        <Face agents={crew.agents} id={task.agentId} />
        <span className="task-row-text">
          <span className="task-row-title">{task.title}</span>
          <span className="task-row-meta">{meta(task, state, crew)}</span>
        </span>
      </button>
      <span className="task-row-actions">
        {state === "needs" && (
          <Button variant="primary" size="xs" onPress={() => onOpen(chat)}>
            {t("tasks.seeRequest")}
          </Button>
        )}
        {state === "yours" && (
          <>
            <Button size="xs" onPress={() => onOpen(chat)}>
              {t("tasks.review")}
            </Button>
            {onDone && (
              <Button variant="ghost" size="xs" className="zr-icon-button" aria-label={t("tasks.markDone")} onPress={() => onDone(task)}>
                <Check size={16} strokeWidth={1.6} aria-hidden />
              </Button>
            )}
          </>
        )}
        {state === "queued" && task.taskChatId === null && onStart && (
          <Button size="xs" onPress={() => onStart(task)}>
            {t("tasks.begin")}
          </Button>
        )}
        <StateMark state={state} />
      </span>
    </li>
  )
}

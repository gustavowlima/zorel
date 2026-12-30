// A task as a row (specs 027 and 030): the assignee's face, the title, "{agent} · # {chat} · {by} · {state} · {detail}",
// its one button and its menu; also the group (title, count, card) the list draws.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Spinner, cx, itemEvents } from "@zorel/ui"
import { ChevronRight } from "@zorel/icons"
import { Fragment, type ReactNode } from "react"
import { formatAge } from "@zorel/i18n"
import { time } from "../agenda/format"
import { usePhone } from "../../shell/phone-nav"
import { m } from "./messages"
import { inSentence, waitOf, workChat, type TaskState } from "./rules"
import { canStart, menuAnywhere, TaskMore, type TaskMenuProps } from "./task-menu"
import type { Agent, ChatStatus, Task, Wait } from "./types"

export interface Crew {
  agents: readonly Agent[]
  statuses: Readonly<Record<string, ChatStatus>>
  /** The commands agents left running (spec 063). */
  running: readonly Wait[]
}

/** An agent's name, or Zorel's when there is none. */
export const agentName = (agents: readonly Agent[], id: string | null | undefined): string => agents.find((a) => a.id === id)?.name ?? t("app.name")

export function Face({ agents, id, size = 28 }: { agents: readonly Agent[]; id: string; size?: number }) {
  const at = agents.findIndex((a) => a.id === id)
  return <AgentFace name={agentName(agents, id)} color={agents[at]?.color ?? null} position={Math.max(at, 0)} size={size} />
}

/** What the state says about a task: its age, what the agent is doing, when it closed; null when the state says it all. */
export function detail(task: Task, state: TaskState, { agents, statuses, running }: Crew, now = Date.now()): string | null {
  const left = waitOf(task, running)
  const mates = (statuses[workChat(task)]?.waits ?? []).filter((w) => w.agentId === task.agentId).flatMap((w) => w.on)
  const awaited = mates.length ? mates.map((id) => agentName(agents, id)).join(", ") : left && left.until == null && inSentence(left.why)
  const until = !mates.length && left?.until != null ? m("waitsUntil", { time: time(left.until, now) }) : null
  const details: Record<TaskState, string | null> = {
    yours: t("tasks.finished", { age: formatAge(task.updatedAt, now) }),
    queued: t("tasks.openFor", { age: formatAge(task.createdAt, now) }),
    working: statuses[workChat(task)]?.label || null,
    done: task.closedAt == null ? null : time(task.closedAt, now),
    needs: null,
    blocked: null,
    waiting: awaited ? m("waitsFor", { what: awaited }) : until
  }
  return details[state]
}

/** Where a task lives and who asked for it: "# {chat} · {by}". */
export function where(task: Task, { agents }: Crew): string {
  const by = task.byAgentId == null ? t("tasks.byYou") : t("tasks.by", { name: agentName(agents, task.byAgentId) })
  return `# ${task.chatTitle} · ${by}`
}

/** How much of what counts as done has its proof; null once it is closed, or with nothing to prove. */
const proven = (task: Task): string | null =>
  task.checks?.length && !task.closed ? m("proven", { done: task.checks.filter((c) => c.proof).length, total: task.checks.length }) : null

/** The colour a state's name is drawn in: amber waits for the person, red failed, green is happening now. */
export const STATE_TONE: Record<TaskState, string> = {
  needs: "text-warning",
  blocked: "text-danger",
  yours: "text-fg-muted",
  working: "text-success",
  waiting: "text-fg-muted",
  queued: "text-fg-muted",
  done: "text-fg-muted"
}

/** The word a row says about its state, when its group's title doesn't say it already. */
function stateWord(state: TaskState, said: string | null): string | null {
  if (state === "needs") return m("needsWord")
  if (state === "blocked") return t("tasks.state.blocked").toLowerCase()
  if (state === "yours") return m("forReview")
  return state === "working" && !said ? t("tasks.state.working").toLowerCase() : null
}

/** The state's name for a screen reader, which hears it change. */
function StateMark({ state }: { state: TaskState }) {
  return <span className="sr-only" role="status">{t(`tasks.state.${state}`)}</span>
}

/** A group: its title and count, an optional note, then its rows. With `onToggle` it folds under its title. */
export function Group({ title, count, note, open = true, onToggle, children }: { title: string; count: number; note?: string; open?: boolean; onToggle?: () => void; children: ReactNode }) {
  const heading = (
    <>
      {title}
      <span className="text-small font-normal tracking-normal text-fg-muted tabular-nums">{count}</span>
    </>
  )
  return (
    <section className="flex flex-col gap-4 phone:gap-3" aria-label={title}>
      <header className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="m-0 text-title leading-title font-semibold tracking-[-0.02em] phone:text-lead">
          {onToggle ? (
            <button type="button" className="-mx-2 flex cursor-default items-center gap-2 rounded-control border-0 bg-transparent px-2 py-0 text-inherit [font:inherit] hover:bg-hover active:bg-select touch:min-h-11" aria-expanded={open} onClick={onToggle}>
              {heading}
              <ChevronRight size={16} aria-hidden className={cx("flex-none text-fg-muted transition-transform duration-(--dur-fast) motion-reduce:transition-none", open && "rotate-90")} />
            </button>
          ) : (
            <span className="flex items-baseline gap-2">{heading}</span>
          )}
        </h2>
        {note && <span className="text-small text-fg-muted">{note}</span>}
      </header>
      {open && children}
    </section>
  )
}

/** The card a group's rows sit on; on a phone the rows sit on the page. */
export const CARD = "m-0 flex list-none flex-col overflow-hidden rounded-card border border-border bg-surface p-0 phone:overflow-visible phone:rounded-none phone:border-0 phone:bg-transparent"

export const ROW = "relative flex min-h-(--row-h) items-center gap-3 border-t border-border pr-5 transition-colors duration-(--dur-fast) first:border-t-0 hover:bg-hover has-aria-[current]:bg-hover motion-reduce:transition-none phone:flex-wrap phone:gap-x-1 phone:gap-y-0 phone:border-t-0 phone:pr-0"

/** The first row that waits for the person: the amber edge. */
const LEAD = "bg-raised before:absolute before:top-4.5 before:bottom-4.5 before:left-0 before:w-0.5 before:rounded-r-full before:bg-warning phone:-mx-3 phone:rounded-card phone:px-3"

/** The click target of a row: the face (or mark) and the text. */
export const ROW_MAIN = "flex min-w-0 flex-1 cursor-default items-center gap-3.5 self-stretch border-0 bg-transparent py-3 pr-0 pl-5 text-left text-inherit [font:inherit] phone:basis-52 phone:pl-0"

export function RowText({ title, meta }: { title: string; meta: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-body leading-body font-medium phone:line-clamp-2 phone:whitespace-normal">{title}</span>
      <span className="truncate text-small leading-small text-fg-muted">{meta}</span>
    </span>
  )
}

interface RowProps extends TaskMenuProps {
  task: Task
  state: TaskState
  crew: Crew
  /** The task open beside the list. */
  openId: string | null
  /** The first row of what waits for the person. */
  lead?: boolean
  onSee: (task: Task) => void
  onOpen: (chatId: string) => void
  /** Planned task: starts it. Absent: no Start button. */
  onStart?: (task: Task) => void
}

/** A task's row: a click opens the task beside the list. The one button it may carry is what moves it; the rest is in its menu. */
export function TaskRow({ task, state, crew, openId, lead, onSee, onOpen, onStart, onMenu, onAction }: RowProps) {
  const chat = workChat(task)
  const phone = usePhone()
  const menu = (x: number, y: number) => onMenu(task, state, { x, y })
  const said = detail(task, state, crew)
  const word = stateWord(state, said)
  // A phone's line is short: who does it, its state, then what the state says, else where it is from.
  const parts = [agentName(crew.agents, task.agentId), ...(phone ? [] : [where(task, crew), proven(task)]), word && <span className={STATE_TONE[state]}>{word}</span>, said ?? (phone && !word ? task.chatTitle : null)].filter(Boolean)
  const action =
    state === "needs" ? { label: t("tasks.seeRequest"), run: () => onOpen(chat) }
    : state === "yours" ? { label: t("tasks.review"), run: () => onOpen(chat) }
    : canStart(task, state) && onStart ? { label: t("tasks.begin"), run: () => onStart(task) }
    : null
  return (
    <li className={cx(ROW, lead && LEAD)} data-testid={`task-row-${task.id}`} onContextMenu={menuAnywhere(menu)}>
      <button type="button" className={ROW_MAIN} aria-current={openId === task.id || undefined} {...itemEvents(() => onSee(task), menu)}>
        <Face agents={crew.agents} id={task.agentId} size={32} />
        <RowText title={task.title} meta={parts.map((part, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no id and are drawn together.
          <Fragment key={i}>{i > 0 && " · "}{part}</Fragment>
        ))} />
      </button>
      {action && (
        <span className="flex flex-none phone:order-1 phone:basis-full phone:pb-3 phone:pl-11.5">
          <Button size="sm" className="min-w-24 phone:h-11" onPress={action.run}>
            {action.label}
          </Button>
        </span>
      )}
      <span className="flex flex-none items-center gap-2">
        {state === "working" && <span aria-hidden className="inline-flex"><Spinner label={t("tasks.state.working")} className="border-t-success!" /></span>}
        <StateMark state={state} />
        <TaskMore task={task} state={state} onAction={onAction} />
      </span>
    </li>
  )
}

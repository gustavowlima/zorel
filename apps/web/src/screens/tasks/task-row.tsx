// A task as a row (specs 027 and 030): the assignee's face, the title, "{agent} · # {chat} · {by} · {detail}", the
// actions, and the live state as a dot and a label; also the group heading both the list and the board use.
import { t } from "@zorel/i18n"
import { AgentFace, Button, cx, itemEvents } from "@zorel/ui"
import { Check } from "@zorel/icons"
import type { ComponentProps, ReactNode } from "react"
import { formatAge } from "@zorel/i18n"
import { time } from "../agenda/format"
import { usePhone } from "../../shell/phone-nav"
import { ROW_RULE } from "../row-list"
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

/** The line under a task's title: who does it, where, who asked, what is proven, then what the state says about it. */
export function meta(task: Task, state: TaskState, crew: Crew, now = Date.now()): string {
  return [agentName(crew.agents, task.agentId), where(task, crew), proven(task), detail(task, state, crew, now)].filter(Boolean).join(" · ")
}

/** The same on a phone, where a line is short: who does it, then what its state says, else where it is from. */
const shortMeta = (task: Task, state: TaskState, crew: Crew): string => `${agentName(crew.agents, task.agentId)} · ${detail(task, state, crew) ?? task.chatTitle}`

/** The colour a state is drawn in (its dot, its name, a board column's head): colour is never the only sign, the name travels with it. */
export const STATE_TONE: Record<TaskState, string> = {
  needs: "text-warning",
  blocked: "text-danger",
  yours: "text-accent-text",
  working: "text-accent-text",
  waiting: "text-fg-muted",
  queued: "text-fg-dim",
  done: "text-success"
}

/** The state's dot takes the text colour; Your turn is a ring so it reads apart from Working, which has a halo. */
const DOT_LOOK: Partial<Record<TaskState, string>> = {
  yours: "bg-transparent inset-ring-2 inset-ring-current",
  working: "ring-3 ring-accent-soft"
}

export function StateDot({ state }: { state: TaskState }) {
  return <span className={cx("inline-block size-1.75 flex-none rounded-full bg-current", DOT_LOOK[state])} aria-hidden />
}

/** The state's name for a screen reader, which hears it change; on screen the group's heading says it once for all its rows. */
function StateMark({ state }: { state: TaskState }) {
  return <span className="sr-only" role="status">{t(`tasks.state.${state}`)}</span>
}

/** The small count after a heading. */
export function Count({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-hover px-1.25 text-label font-semibold text-fg-muted", className)} />
}

/** A group's heading: its state's dot, the title, its count in a pill, an optional note after a dot. */
export function Group({ state, title, count, note, children }: { state?: TaskState; title: string; count: number; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <header className="flex items-center gap-2 px-1 phone:px-0">
        {state && <span className={cx("inline-flex phone:hidden", STATE_TONE[state])}><StateDot state={state} /></span>}
        <h2 className="m-0 flex-none text-small font-semibold text-fg-secondary phone:font-normal phone:text-fg-muted">{title}</h2>
        <Count className="phone:hidden">{count}</Count>
        {note && <span className="truncate text-label font-medium text-fg-dim">· {note}</span>}
      </header>
      {children}
    </section>
  )
}

/** A row of the card: one row element with the hairline, the part that opens it (`Main`), its actions. */
export const ROW = cx("flex min-h-(--row-h) items-center gap-3 pr-3.5 phone:flex-wrap phone:gap-y-0 phone:pr-0 transition-colors duration-(--dur-fast) hover:bg-hover has-aria-[current]:bg-hover motion-reduce:transition-none", ROW_RULE)

/** The click target of a row: the face (or mark) and the text. */
export const ROW_MAIN = "flex min-w-0 flex-1 phone:basis-52 cursor-default items-center gap-3 self-stretch border-0 bg-transparent py-2.5 pr-0 pl-3.5 phone:pl-0 text-left text-inherit [font:inherit]"

export function RowText({ title, meta }: { title: string; meta: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-body-sm leading-small font-medium phone:line-clamp-2 phone:whitespace-normal">{title}</span>
      <span className="truncate text-small-sm leading-label text-fg-muted">{meta}</span>
    </span>
  )
}

interface RowProps extends TaskMenuProps {
  task: Task
  state: TaskState
  crew: Crew
  /** The task open beside the list. */
  openId: string | null
  onSee: (task: Task) => void
  onOpen: (chatId: string) => void
  /** Planned task: starts it. Absent: no Start button. */
  onStart?: (task: Task) => void
  onDone?: (task: Task) => void
}

/** A task's row: a click opens the task beside the list. Actions sit before the state's mark. */
export function TaskRow({ task, state, crew, openId, onSee, onOpen, onStart, onDone, onMenu, onAction }: RowProps) {
  const chat = workChat(task)
  const phone = usePhone()
  const menu = (x: number, y: number) => onMenu(task, state, { x, y })
  return (
    <li className={ROW} data-testid={`task-row-${task.id}`} onContextMenu={menuAnywhere(menu)}>
      <button className={ROW_MAIN} aria-current={openId === task.id || undefined} {...itemEvents(() => onSee(task), menu)}>
        <Face agents={crew.agents} id={task.agentId} />
        <RowText title={task.title} meta={phone ? shortMeta(task, state, crew) : meta(task, state, crew)} />
      </button>
      <span className="flex flex-none items-center gap-1.5 phone:my-1.5 phone:ml-auto">
        {state === "needs" && (
          <Button size="xs" onPress={() => onOpen(chat)}>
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
                <Check size={16} aria-hidden />
              </Button>
            )}
          </>
        )}
        {canStart(task, state) && onStart && (
          <Button size="xs" onPress={() => onStart(task)}>
            {t("tasks.begin")}
          </Button>
        )}
        <StateMark state={state} />
        {!phone && <TaskMore task={task} state={state} onAction={onAction} />}
      </span>
    </li>
  )
}

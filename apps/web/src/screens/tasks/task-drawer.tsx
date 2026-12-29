// A task open beside the list or its chat (over it when the window is narrow): who does it and how it stands, what is
// happening, what came of it, its subtasks, what counts as done, where it came from, what can be done with it, then its work. Started, that is its own chat, live, where the person can also answer; planned, the text it will start with.
import { t } from "@zorel/i18n"
import { Check } from "@zorel/icons"
import { Button, Drawer, Spinner, cx } from "@zorel/ui"
import { lazy, Suspense, useState, type ReactNode } from "react"
import { usePhone } from "../../shell/phone-nav"
import { time } from "../agenda/format"
import "../chat/chat.css"
import { m } from "./messages"
import { isYours, stateOf, type TaskState } from "./rules"
import { canStart, taskEntries, taskIcon, type TaskMenuProps } from "./task-menu"
import { agentName, detail, Face, STATE_TONE, where, type Crew } from "./task-row"
import type { Task } from "./types"

// The chat screen is another place's chunk: read only once a task with a chat is open.
const ChatScreen = lazy(() => import("../chat/chat-screen").then((mod) => ({ default: mod.ChatScreen })))
const WaitDrawer = lazy(() => import("../chat/wait-drawer").then((mod) => ({ default: mod.WaitDrawer })))
const PLACE = "max-w-full bg-canvas @max-[56rem]:absolute @max-[56rem]:inset-y-0 @max-[56rem]:right-0 @max-[56rem]:z-5 @max-[56rem]:shadow-float"

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" aria-label={name}>
      <h3 className="m-0 text-small font-medium text-fg-muted">{name}</h3>
      {children}
    </section>
  )
}

/** What counts as done (spec 058): each item with what shows it, or still to show. */
function DoneWhen({ checks }: { checks: NonNullable<Task["checks"]> }) {
  return (
    <Part name={m("doneWhen")}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {checks.map((c) => (
          <li key={c.text} className="flex items-start gap-2 text-small">
            {c.proof ? <Check size={16} className="mt-0.5 flex-none text-success" aria-hidden /> : <span className="mx-0.5 mt-1 size-3 flex-none rounded-full text-fg-dim inset-ring inset-ring-current" aria-hidden />}
            <span className="flex min-w-0 flex-col wrap-anywhere">
              <span className="text-fg-secondary">{c.text}</span>
              {c.proof ? <span className="text-fg-muted">{c.proof}</span> : <span className="sr-only">{m("noProof")}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Part>
  )
}

/** A subtask its agent does in the same conversation is done or not yet: what that chat is doing says nothing of this one. */
const subState = (sub: Task, { statuses, running }: Crew): TaskState => (sub.closed || isYours(sub) ? "done" : sub.taskChatId ? stateOf(sub, [], statuses, running) : "queued")

interface TaskDrawerProps {
  task: Task
  state: TaskState
  crew: Crew
  /** What it was split into, by its own agent. */
  subs?: readonly Task[]
  /** What came of it, as its agent reported it. */
  result?: ReactNode
  /** How it stands, when the place says it in its own way; else the state's name. */
  mark?: ReactNode
  onAction: TaskMenuProps["onAction"]
  onOpen: (chatId: string) => void
  onClose: () => void
}

export function TaskDrawer({ task, state, crew, subs = [], result, mark, onAction, onOpen, onClose }: TaskDrawerProps) {
  const [wait, setWait] = useState<string>() // the command whose output takes this drawer's place (spec 063)
  const now = Date.now()
  const source = [where(task, crew), task.closedAt === null ? m("created", { time: time(task.createdAt, now) }) : m("closedAt", { time: time(task.closedAt, now) })].join(" · ")
  const doing = state === "working" || (state === "waiting" && !mark) ? detail(task, state, crew) : null
  const names = [...new Set([task.agentId, ...subs.map((x) => x.agentId)])].map((id) => agentName(crew.agents, id)).join(", ")
  // The menu's entries, what moves the task first; Delete stays in the menu.
  const phone = usePhone() // its row there has no menu: Delete is here
  const entries = taskEntries(task, state).flatMap((entry) => (entry.type === "item" && (phone || entry.id !== "delete") ? [entry] : []))
  const actions = [...entries.filter((entry) => entry.id !== "chat"), ...entries.filter((entry) => entry.id === "chat")]
  if (wait && task.taskChatId) {
    return <Suspense fallback={null}><WaitDrawer chatId={task.taskChatId} id={wait} agents={crew.agents} onBack={() => setWait(undefined)} onClose={onClose} className={PLACE} /></Suspense>
  }
  return (
    <Drawer
      title={<span className="line-clamp-2 wrap-anywhere" title={task.title}>{task.title}</span>}
      label={t("task.panel", { title: task.title })}
      closeLabel={t("task.close")}
      resizeLabel={m("resize")}
      onClose={onClose}
      width={480}
      min={360}
      max={720}
      className={PLACE}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex max-h-1/2 flex-none flex-col border-b border-border">
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pt-4 pb-2">
            <div className="flex items-center gap-2.5 text-body-sm text-fg-secondary">
              <Face agents={crew.agents} id={task.agentId} size={18} />
              <span className="min-w-0 flex-1 truncate">{names}</span>
              {mark && typeof mark !== "string" ? mark : <span className={cx("flex-none text-small", mark ? "text-fg-muted" : STATE_TONE[state])} role="status">{mark ?? t(`tasks.state.${state}`)}</span>}
            </div>
            {doing && <Part name={m("now")}><p className="m-0 text-small text-fg-secondary wrap-anywhere">{doing}</p></Part>}
            {result && <Part name={m("result")}>{result}</Part>}
            {subs.length > 0 && (
              <Part name={m("subtasks")}>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {subs.map((sub) => (
                    <li key={sub.id} className="flex items-center gap-2.5 text-small">
                      <Face agents={crew.agents} id={sub.agentId} size={18} />
                      <span className="min-w-0 flex-1 truncate text-fg-secondary" title={sub.title}>{sub.title}</span>
                      <span className="flex-none text-fg-dim">{t(`tasks.state.${subState(sub, crew)}`)}</span>
                    </li>
                  ))}
                </ul>
              </Part>
            )}
            {!!task.checks?.length && <DoneWhen checks={task.checks} />}
            <p className="m-0 flex-none truncate text-small text-fg-dim" title={source}>{source}</p>
          </div>
          <div className="flex flex-none flex-wrap gap-2 px-4 pt-2 pb-4">
            {actions.map((entry) => {
              const Icon = taskIcon(entry.id)
              return (
                <Button key={entry.id} size="sm" variant={entry.id === "start" ? "primary" : entry.id === "chat" ? "ghost" : "secondary"} onPress={() => onAction(task, entry.id)}>
                  {Icon && <Icon size={16} aria-hidden />}
                  {entry.label}
                </Button>
              )
            })}
          </div>
        </div>
        {task.taskChatId ? (
          <div className="min-h-0 flex-1">
            <Suspense fallback={<div className="grid h-full place-items-center"><Spinner label={t("common.loading")} /></div>}>
              <ChatScreen key={task.taskChatId} chatId={task.taskChatId} embedded onOpenTask={onOpen} onOpenWait={setWait} />
            </Suspense>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            {task.detail && (
              <section className="flex flex-col gap-1.5">
                <h3 className="m-0 text-small font-semibold text-fg-secondary">{t("tasks.new.detail")}</h3>
                <p className="m-0 text-body-sm whitespace-pre-wrap wrap-anywhere">{task.detail}</p>
              </section>
            )}
            <p className="m-0 text-small text-fg-muted">{m(canStart(task, state) ? "planned" : "elsewhere")}</p>
          </div>
        )}
      </div>
    </Drawer>
  )
}

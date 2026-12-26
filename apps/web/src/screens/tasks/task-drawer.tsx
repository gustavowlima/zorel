// A task open beside the list (over it when the window is narrow): its state, who does it, where it came from and when, what can be done with it, then its
// work. Started, that is its own chat, live, where the person can also answer; planned, the text it will start with.
import { t } from "@zorel/i18n"
import { Check } from "@zorel/icons"
import { Button, Drawer, Spinner, cx } from "@zorel/ui"
import { lazy, Suspense, type ReactNode } from "react"
import { time } from "../agenda/format"
import "../chat/chat.css"
import { m } from "./messages"
import type { TaskState } from "./rules"
import { canStart, taskEntries, taskIcon, type TaskMenuProps } from "./task-menu"
import { agentName, Face, STATE_TONE, StateDot, where, type Crew } from "./task-row"
import type { Task } from "./types"

// The chat screen is another place's chunk: read only once a task with a chat is open.
const ChatScreen = lazy(() => import("../chat/chat-screen").then((mod) => ({ default: mod.ChatScreen })))

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-muted">{name}</dt>
      <dd className="m-0 flex min-w-0 items-center gap-2 text-fg-secondary">{children}</dd>
    </>
  )
}

/** What counts as done (spec 058): each item with what shows it, or still to show. */
function DoneWhen({ checks }: { checks: NonNullable<Task["checks"]> }) {
  return (
    <section className="flex flex-col gap-2" aria-label={m("doneWhen")}>
      <h3 className="m-0 text-small font-medium text-fg-muted">{m("doneWhen")}</h3>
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
    </section>
  )
}

interface TaskDrawerProps {
  task: Task
  state: TaskState
  crew: Crew
  onAction: TaskMenuProps["onAction"]
  onOpen: (chatId: string) => void
  onClose: () => void
}

export function TaskDrawer({ task, state, crew, onAction, onOpen, onClose }: TaskDrawerProps) {
  const now = Date.now()
  const source = where(task, crew)
  // The menu's entries, what moves the task first; Delete stays in the menu.
  const entries = taskEntries(task, state).flatMap((entry) => (entry.type === "item" && entry.id !== "delete" ? [entry] : []))
  const actions = [...entries.filter((entry) => entry.id !== "chat"), ...entries.filter((entry) => entry.id === "chat")]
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
      className="max-w-full bg-canvas @max-[56rem]:absolute @max-[56rem]:inset-y-0 @max-[56rem]:right-0 @max-[56rem]:z-5 @max-[56rem]:shadow-float"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex max-h-1/2 flex-none flex-col gap-4 overflow-y-auto border-b border-border p-4">
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-2 text-small">
            <Fact name={m("state")}>
              <span className={cx("inline-flex items-center gap-2", STATE_TONE[state])} role="status">
                <StateDot state={state} />
                {t(`tasks.state.${state}`)}
              </span>
            </Fact>
            <Fact name={m("assignee")}>
              <Face agents={crew.agents} id={task.agentId} size={18} />
              <span className="truncate">{agentName(crew.agents, task.agentId)}</span>
            </Fact>
            <Fact name={m("from")}>
              <span className="truncate" title={source}>{source}</span>
            </Fact>
            <Fact name={m("created")}>{time(task.createdAt, now)}</Fact>
            {task.closedAt !== null && <Fact name={m("closedAt")}>{time(task.closedAt, now)}</Fact>}
          </dl>
          {!!task.checks?.length && <DoneWhen checks={task.checks} />}
          <div className="flex flex-wrap gap-2">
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
              <ChatScreen key={task.taskChatId} chatId={task.taskChatId} embedded onOpenTask={onOpen} />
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

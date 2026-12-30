// A task open: a dialog over the Tasks screen (its work at the left, its facts at the right), a side panel in a chat and on a phone. Who does it and how it stands, what is
// happening, what came of it, its subtasks, what counts as done, where it came from, what can be done with it, then its work. Started, that is its own chat, live, where the person can also answer; planned, the text it will start with.
import { t } from "@zorel/i18n"
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "@zorel/icons"
import { Button, Collapse, Dialog, DialogHeader, Drawer, IconButton, Spinner, cx } from "@zorel/ui"
import { lazy, Suspense, useState, type ReactNode } from "react"
import { usePhone } from "../../shell/phone-nav"
import { time } from "../agenda/format"
import "../chat/chat.css"
import { m as chat } from "../chat/messages"
import { m } from "./messages"
import { isYours, stateOf, type TaskState } from "./rules"
import { canStart, taskEntries, taskIcon, type TaskMenuProps } from "./task-menu"
import { agentName, detail, Face, STATE_TONE, type Crew } from "./task-row"
import type { Task } from "./types"

// The chat screen is another place's chunk: read only once a task with a chat is open.
const ChatScreen = lazy(() => import("../chat/chat-screen").then((mod) => ({ default: mod.ChatScreen })))
const WaitDrawer = lazy(() => import("../chat/wait-drawer").then((mod) => ({ default: mod.WaitDrawer })))
const PLACE = "max-w-full @max-[56rem]:absolute @max-[56rem]:inset-y-0 @max-[56rem]:right-0 @max-[56rem]:z-5 @max-[56rem]:shadow-float"

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={name}>
      <h3 className="m-0 text-lead leading-lead font-semibold">{name}</h3>
      {children}
    </section>
  )
}

/** A step's mark, as the chat's timeline draws it: a check when done, amber while it waits for the person, green while it happens, else an empty ring. */
function Mark({ state }: { state: TaskState }) {
  if (state === "done") {
    return (
      <span className="grid size-4.5 flex-none place-items-center rounded-full bg-success-soft text-success" aria-hidden>
        <Check size={12} />
      </span>
    )
  }
  const tone = state === "needs" ? "border-warning" : state === "working" ? "border-success" : "border-fg-dim"
  return (
    <span className={cx("grid size-4.5 flex-none place-items-center rounded-full border-[1.5px]", tone)} aria-hidden>
      {(state === "needs" || state === "working") && <span className={cx("size-1.5 rounded-full", state === "needs" ? "bg-warning" : "bg-success")} />}
    </span>
  )
}

/** A line of a timeline: its mark, joined to the next one. */
function Step({ state, title, note }: { state: TaskState; title: string; note?: ReactNode }) {
  return (
    <li className="relative flex gap-3.5 pb-5 last:pb-0 after:absolute after:top-6.5 after:bottom-1 after:left-2.25 after:w-px after:bg-border last:after:hidden">
      <span className="mt-0.5 flex">
        <Mark state={state} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
        <span className="text-body leading-body font-medium">{title}</span>
        {note && <span className="text-small leading-small text-fg-muted">{note}</span>}
      </span>
    </li>
  )
}

/** What counts as done (spec 058): each item with what shows it, or still to show. */
function DoneWhen({ checks }: { checks: NonNullable<Task["checks"]> }) {
  return (
    <Part name={m("doneWhen")}>
      <ul className="m-0 flex list-none flex-col p-0">
        {checks.map((c) => (
          <Step key={c.text} state={c.proof ? "done" : "queued"} title={c.text} note={c.proof ?? <span className="sr-only">{m("noProof")}</span>} />
        ))}
      </ul>
    </Part>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="flex-none text-fg-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-right wrap-anywhere">{children}</dd>
    </div>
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
  /** The way back to what this was opened from. */
  lead?: ReactNode
  /** Over the screen instead of beside it. */
  dialog?: boolean
  onClose: () => void
}

export function TaskDrawer({ task, state, crew, subs = [], result, mark, onAction, onOpen, lead, dialog = false, onClose }: TaskDrawerProps) {
  const [wait, setWait] = useState<string>() // the command whose output takes this drawer's place (spec 063)
  const [folded, setFolded] = useState<{ id: string; open: boolean }>() // a phone's "Details" line, per task
  const now = Date.now()
  const doing = state === "working" || (state === "waiting" && !mark) ? detail(task, state, crew) : null
  const names = [...new Set([task.agentId, ...subs.map((x) => x.agentId)])].map((id) => agentName(crew.agents, id)).join(", ")
  // The menu's entries, what moves the task first; Delete stays in the menu, unless this covers it.
  const phone = usePhone()
  const covers = phone || dialog
  const more = folded?.id === task.id ? folded.open : !task.taskChatId
  const entries = taskEntries(task, state).flatMap((entry) => (entry.type === "item" && (covers || entry.id !== "delete") ? [entry] : []))
  const actions = [...entries.filter((entry) => entry.id !== "chat"), ...entries.filter((entry) => entry.id === "chat")]
  const output = wait && task.taskChatId ? (
    <Suspense fallback={null}>
      <WaitDrawer chatId={task.taskChatId} id={wait} agents={crew.agents} lead={<IconButton icon={ChevronLeft} label={chat("waitBack")} onPress={() => setWait(undefined)} />} onClose={dialog ? undefined : onClose} className={dialog ? "w-full! border-0 [&_[role=separator]]:hidden" : PLACE} />
    </Suspense>
  ) : null
  if (output && !dialog) return output
  const stateWord = mark && typeof mark !== "string" ? mark : <span className={mark ? "text-fg-muted" : STATE_TONE[state]} role="status">{mark ?? t(`tasks.state.${state}`)}</span>
  const facts = (
    <>
      <dl className="m-0 flex flex-col gap-2 text-body-sm leading-body">
        <Fact label={m("who")}>
          <span className="inline-flex items-center gap-2">
            <Face agents={crew.agents} id={task.agentId} size={18} />
            {names}
          </span>
        </Fact>
        <Fact label={m("state")}>
          {stateWord}
        </Fact>
        <Fact label={m("chatFact")}># {task.chatTitle}</Fact>
        <Fact label={m("askedBy")}>{task.byAgentId == null ? m("you") : agentName(crew.agents, task.byAgentId)}</Fact>
        <Fact label={m(task.closedAt === null ? "createdFact" : "closedFact")}>{time(task.closedAt ?? task.createdAt, now)}</Fact>
      </dl>
      {doing && <Part name={m("now")}><p className="m-0 text-body wrap-anywhere">{doing}</p></Part>}
      {result && <Part name={m("result")}>{result}</Part>}
      {subs.length > 0 && (
        <Part name={m("subtasks")}>
          <ul className="m-0 flex list-none flex-col p-0">
            {subs.map((sub) => {
              const at = subState(sub, crew)
              return <Step key={sub.id} state={at} title={sub.title} note={<>{agentName(crew.agents, sub.agentId)} · {t(`tasks.state.${at}`)}</>} />
            })}
          </ul>
        </Part>
      )}
      {!!task.checks?.length && <DoneWhen checks={task.checks} />}
    </>
  )
  const buttons = actions.map((entry) => {
    const Icon = taskIcon(entry.id)
    return (
      <Button key={entry.id} size="sm" variant={entry.id === "start" ? "primary" : entry.id === "chat" || entry.id === "delete" ? "ghost" : "secondary"} {...(entry.id === "delete" && { className: "text-danger" })} onPress={() => onAction(task, entry.id)}>
        {Icon && <Icon size={16} aria-hidden />}
        {entry.label}
      </Button>
    )
  })
  const work = task.taskChatId ? (
    <div className="min-h-0 flex-1">
      <Suspense fallback={<div className="grid h-full place-items-center"><Spinner label={t("common.loading")} /></div>}>
        <ChatScreen key={task.taskChatId} chatId={task.taskChatId} embedded onOpenTask={onOpen} onOpenWait={setWait} />
      </Suspense>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      {task.detail && (
        <Part name={t("tasks.new.detail")}>
          <p className="m-0 text-body whitespace-pre-wrap wrap-anywhere">{task.detail}</p>
        </Part>
      )}
      <p className="m-0 text-small text-fg-muted">{m(canStart(task, state) ? "planned" : "elsewhere")}</p>
    </div>
  )
  const about = (
    <>
      <div className="flex min-h-0 flex-col gap-8 overflow-y-auto px-4 pt-4 pb-2">
        {facts}
      </div>
      <div className="flex flex-none flex-wrap gap-2 px-4 pt-3 pb-4">
        {buttons}
      </div>
    </>
  )
  if (dialog) {
    return (
      <Dialog
        title={task.title}
        isOpen
        onClose={onClose}
        width={1040}
        contentClassName="h-[min(46rem,var(--dialog-room))] gap-0 p-0"
        header={(title) => <div className="flex-none border-b border-border py-3 pr-3 pl-5"><DialogHeader title={title} closeLabel={t("task.close")} onClose={onClose} /></div>}
      >
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{output ?? work}</div>
          <aside className="flex w-80 flex-none flex-col border-l border-border bg-field" aria-label={t("task.panel", { title: task.title })}>
            <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-5">{facts}</div>
            <div className="flex flex-none flex-col gap-2 border-t border-border p-4">{buttons}</div>
          </aside>
        </div>
      </Dialog>
    )
  }
  return (
    <Drawer
      title={<span className="line-clamp-2 wrap-anywhere" title={task.title}>{task.title}</span>}
      label={t("task.panel", { title: task.title })}
      lead={lead}
      closeLabel={t("task.close")}
      resizeLabel={m("resize")}
      onClose={onClose}
      width={420}
      min={360}
      max={720}
      className={PLACE}
    >
      <div className="flex h-full min-h-0 flex-col">
        {phone ? (
          // A phone gives the height to the conversation: the facts and the buttons wait behind one line.
          <div className="flex flex-none flex-col border-b border-border">
            <Button variant="ghost" className="h-auto min-h-11 w-full flex-none justify-start gap-2 rounded-none px-4" aria-expanded={more} onPress={() => setFolded({ id: task.id, open: !more })}>
              {more ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
              <span className="flex-1 text-left">{m("details")}</span>
              {!more && <span className="text-small">{stateWord}</span>}
            </Button>
            <Collapse open={more}>
              <div className="flex max-h-[60dvh] flex-col">{about}</div>
            </Collapse>
          </div>
        ) : (
          <div className="flex max-h-1/2 flex-none flex-col border-b border-border">{about}</div>
        )}
        {work}
      </div>
    </Drawer>
  )
}

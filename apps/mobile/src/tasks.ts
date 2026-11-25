// Tasks on the phone (spec 027 live states, spec 030 FR-003): the live state is derived here from the task, its chat's
// ChatStatus and the chats with an open approval, never stored. One state per task, by priority.
import type { Task } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { addDays, startOfDay } from "./agenda.ts"

export type TaskState = "needsYou" | "blocked" | "yourTurn" | "working" | "waitingAgent" | "queued"
// The groups of the Tarefas list, in this order.
export const TASK_ORDER: ReadonlyArray<TaskState> = ["yourTurn", "needsYou", "blocked", "working", "waitingAgent", "queued"]

// Sua vez: open, and the agent reported done (the person reviews it and concludes).
export const isYourTurn = (t: Pick<Task, "closed" | "outcome">) => t.closed === null && t.outcome === "done"

// The chat whose status speaks for the task: its own hand-off chat, else the one it came from.
export const taskChat = (t: Pick<Task, "taskChatId" | "chatId">) => t.taskChatId ?? t.chatId

export function taskState(t: Task, statuses: Readonly<Record<string, ChatStatus>>, asking: ReadonlySet<string>): TaskState {
  const chat = taskChat(t)
  const s = statuses[chat]
  if (asking.has(chat) || s?.state === "waiting") return "needsYou"
  if (t.outcome === "blocked") return "blocked"
  if (isYourTurn(t)) return "yourTurn"
  if (s?.state === "running") return "working"
  if (s?.waits?.length) return "waitingAgent"
  return "queued"
}

export function groupTasks(tasks: ReadonlyArray<Task>, statuses: Readonly<Record<string, ChatStatus>>, asking: ReadonlySet<string>) {
  const by = new Map<TaskState, Task[]>()
  for (const t of [...tasks].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const s = taskState(t, statuses, asking)
    by.set(s, [...(by.get(s) ?? []), t])
  }
  return TASK_ORDER.filter((s) => by.has(s)).map((s) => ({ state: s, tasks: by.get(s)! }))
}

// The closed tasks since a moment (today's history, the last days' done ones).
export const closedSince = (tasks: ReadonlyArray<Task>, since: number): Task[] => tasks.filter((t) => (t.closedAt ?? 0) >= since)

// Todas: the ones done in the last `days` days, today included.
export const doneInDays = (tasks: ReadonlyArray<Task>, days: number, now = Date.now()): Task[] =>
  closedSince(tasks, addDays(startOfDay(now), -(days - 1))).filter((t) => t.closed === "done")

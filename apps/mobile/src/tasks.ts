// Tasks on the phone (spec 027 live states, spec 030 FR-003): the live state is derived here from the task, its chat's
// ChatStatus, the chats with an open approval and the commands left running, never stored. One state per task, by priority.
import type { Agent, Chat, NewTask, Suggestion, Task, Wait } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { addDays, startOfDay } from "./agenda"

export type TaskState = "needsYou" | "blocked" | "yourTurn" | "working" | "waiting" | "queued"
// The groups of the Tarefas list, in this order.
export const TASK_ORDER: ReadonlyArray<TaskState> = ["yourTurn", "needsYou", "blocked", "working", "waiting", "queued"]

// Sua vez: open, and the agent reported done (the person reviews it and concludes).
export const isYourTurn = (t: Pick<Task, "closed" | "outcome">) => t.closed === null && t.outcome === "done"

// The chat whose status speaks for the task: its own hand-off chat, else the one it came from.
export const taskChat = (t: Pick<Task, "taskChatId" | "chatId">) => t.taskChatId ?? t.chatId

// What a task's agent waits for after ending its reply: teammates, else in the task's own chat (spec 063) a time, or
// the command it left running, by the agent's few words. Undefined: nothing.
export function awaited(t: Task, statuses: Readonly<Record<string, ChatStatus>>, running: ReadonlyArray<Wait>): { readonly mates: ReadonlyArray<string> } | { readonly until: number } | { readonly why: string } | undefined {
  const mates = (statuses[taskChat(t)]?.waits ?? []).filter((w) => w.agentId === t.agentId).flatMap((w) => w.on)
  if (mates.length) return { mates }
  const left = running.find((w) => w.chatId === t.taskChatId)
  if (left?.until != null) return { until: left.until }
  return left && { why: inSentence(left.why) }
}

// "Test suite" goes on in a sentence as "test suite"; "CI" and "E2E" stay as they are.
const inSentence = (words: string) => (/^\p{Lu}\p{Ll}/u.test(words) ? words[0]!.toLowerCase() + words.slice(1) : words)

export function taskState(t: Task, statuses: Readonly<Record<string, ChatStatus>>, asking: ReadonlySet<string>, running: ReadonlyArray<Wait> = []): TaskState {
  const chat = taskChat(t)
  const s = statuses[chat]
  if (asking.has(chat) || s?.state === "waiting") return "needsYou"
  if (t.outcome === "blocked") return "blocked"
  if (isYourTurn(t)) return "yourTurn"
  // Its last reply failed: nothing moves it but a person or whoever gave it.
  if (s?.state === "failed" && (t.taskChatId !== null || s.agentId === t.agentId)) return "blocked"
  if (s?.state === "running") return "working"
  return awaited(t, statuses, running) ? "waiting" : "queued"
}

export function groupTasks(tasks: ReadonlyArray<Task>, statuses: Readonly<Record<string, ChatStatus>>, asking: ReadonlySet<string>, running: ReadonlyArray<Wait> = []) {
  const by = new Map<TaskState, Task[]>()
  for (const t of [...tasks].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const s = taskState(t, statuses, asking, running)
    by.set(s, [...(by.get(s) ?? []), t])
  }
  return TASK_ORDER.filter((s) => by.has(s)).map((s) => ({ state: s, tasks: by.get(s)! }))
}

// The closed tasks since a moment (today's history, the last days' done ones).
export const closedSince = (tasks: ReadonlyArray<Task>, since: number): Task[] => tasks.filter((t) => (t.closedAt ?? 0) >= since)

// Todas: the ones done in the last `days` days, today included.
export const doneInDays = (tasks: ReadonlyArray<Task>, days: number, now = Date.now()): Task[] =>
  closedSince(tasks, addDays(startOfDay(now), -(days - 1))).filter((t) => t.closed === "done")

// A task made by hand (spec 030 US10, FR-012). A planned one has no chat of its own yet; Iniciar gives it one.
export const isPlanned = (t: Pick<Task, "closed" | "taskChatId">) => t.closed === null && t.taskChatId === null

export const TITLE_MAX = 200
export type TaskDraft = { readonly title: string; readonly detail: string; readonly agentId: string | undefined; readonly chatId: string | undefined; readonly start: boolean }

// The agent is the one used last (the first choice given) and the channel the one the page was opened from, when it exists.
export const draftDefaults = (choices: ReadonlyArray<Pick<Agent, "id">>, chats: ReadonlyArray<Pick<Chat, "id">>, from?: string): TaskDraft => ({
  title: "",
  detail: "",
  agentId: choices[0]?.id,
  chatId: chats.find((c) => c.id === from)?.id ?? chats[0]?.id,
  start: true
})

// The body to send, or undefined while the draft can't be saved (no title, no agent, no channel, a title too long).
export function newTaskOf(d: TaskDraft): NewTask | undefined {
  const title = d.title.trim()
  if (!title || title.length > TITLE_MAX || !d.agentId || !d.chatId) return undefined
  const detail = d.detail.trim()
  return { title, ...(detail ? { detail } : {}), agentId: d.agentId, chatId: d.chatId, start: d.start }
}

// A suggestion past its expiry is hidden on the phone at once (the engine drops it on the next read). Checked on render
// and refresh only: no timer runs while idle.
export const suggestionLive = (s: Pick<Suggestion, "expiresAt">, now: number) => s.expiresAt == null || s.expiresAt > now

// How long a suggestion stays: minutes under an hour ("some em 12 min"), the clock time after ("até 14:00").
export function suggestionExpiry(s: Pick<Suggestion, "expiresAt">, now: number, until: (time: number) => string, soon: (minutes: number) => string): string | null {
  if (s.expiresAt == null) return null
  const minutes = Math.ceil((s.expiresAt - now) / 60_000)
  return minutes < 60 ? soon(minutes) : until(s.expiresAt)
}

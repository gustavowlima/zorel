// Tasks (specs 027 and 030): the live state of each open task, derived from what the engine already holds (the open
// approvals, the chats' statuses and the task's last report), so it never goes stale; the rules of a new task; the
// board's drop rules. Pure (ported from zorel-model `tasks.rs`).
import type { Agent, Approval, Chat, ChatStatus, NewTask, Suggestion, Task, Wait } from "./types"

/** One live state per open task, in priority order (027 design, "Live states"); `done` is the closed ones. */
export type TaskState = "needs" | "blocked" | "yours" | "working" | "waiting" | "queued" | "done"

/** The open groups, drawn in this order by the list and the board, each with its states in priority order. */
export const GROUPS = [
  { id: "you", states: ["needs", "blocked", "yours"] },
  { id: "doing", states: ["working", "waiting"] },
  { id: "todo", states: ["queued"] }
] as const satisfies readonly { id: string; states: readonly TaskState[] }[]

export type GroupId = (typeof GROUPS)[number]["id"] | "done"

/** A group's tasks, the most pressing state first. */
export const inGroup = <T extends { state: TaskState }>(open: readonly T[], states: readonly TaskState[]): T[] => states.flatMap((state) => open.filter((o) => o.state === state))

/** The chat the task's work happens in: its own hand-off chat, else the chat it came from. */
export const workChat = (task: Task): string => task.taskChatId ?? task.chatId

/** Sua vez: the agent reported done and the person has not closed it yet. */
export const isYours = (task: Task): boolean => task.closed === null && task.outcome === "done"

/** What its agent waits for in the task's own chat (spec 063), a command or a time, of all those not over. */
export const waitOf = (task: Task, running: readonly Wait[]): Wait | undefined => running.find((w) => w.chatId === task.taskChatId)

/** "Test suite" goes on in a sentence as "test suite"; "CI" and "E2E" stay as they are. */
export const inSentence = (words: string) => (/^\p{Lu}\p{Ll}/u.test(words) ? words[0]!.toLowerCase() + words.slice(1) : words)

/**
 * The task's live state, by priority: an open request of its agent in its chat, then the report, then what the chat is
 * doing. One whose agent ended its reply to wait for a command or a time is waiting: it isn't in line.
 */
export function stateOf(task: Task, approvals: readonly Approval[], statuses: Readonly<Record<string, ChatStatus>>, running: readonly Wait[] = []): TaskState {
  if (task.closed !== null) return "done"
  const chat = workChat(task)
  if (approvals.some((a) => a.chatId === chat && (a.agentId == null || a.agentId === task.agentId))) return "needs"
  if (task.outcome === "blocked") return "blocked"
  if (task.outcome === "done") return "yours"
  const status = statuses[chat]
  const idle = waitOf(task, running) ? "waiting" : "queued"
  if (!status) return idle
  // Its last reply failed: nothing moves it but a person or whoever gave it.
  if (status.state === "failed" && (task.taskChatId !== null || status.agentId === task.agentId)) return "blocked"
  const byAgent = status.agentId === task.agentId || (status.agentIds ?? []).includes(task.agentId)
  if (status.state === "running" && byAgent) return "working"
  if ((status.waits ?? []).some((w) => w.agentId === task.agentId)) return "waiting"
  return idle
}

/** Where a task made by hand comes from (POST /api/tasks): a channel the person sees, or a project (a new private channel there). */
export type TaskPlace = { kind: "chat"; id: string } | { kind: "project"; id: string }

/** Why a new task can't be sent yet; the dialog says which. */
export type NewTaskProblem = "title" | "detail" | "agent" | "place"

export const TITLE_MAX = 200
const DETAIL_MAX = 8000

/**
 * The body of POST /api/tasks: the title and the detail trimmed (an empty detail is left out), the contract's limits
 * checked here so a refusal never leaves the dialog.
 */
export function newTask(
  title: string,
  detail: string,
  agent: string | null,
  place: TaskPlace | null,
  start: boolean
): { body: NewTask } | { problem: NewTaskProblem } {
  const cleanTitle = title.trim()
  if (cleanTitle === "" || cleanTitle.length > TITLE_MAX) return { problem: "title" }
  const cleanDetail = detail.trim()
  if (cleanDetail.length > DETAIL_MAX) return { problem: "detail" }
  if (!agent) return { problem: "agent" }
  if (!place) return { problem: "place" }
  const body: NewTask = {
    title: cleanTitle,
    agentId: agent,
    start,
    ...(place.kind === "chat" ? { chatId: place.id } : { projectId: place.id }),
    ...(cleanDetail === "" ? {} : { detail: cleanDetail })
  }
  return { body }
}

/**
 * The agent used last: the first callable agent of the most recent chat that has one, else the first callable. Callable
 * agents are the teammates (not Zorel, not the hidden Installer), not archived, global or of this project.
 */
export function lastUsed(chats: readonly Chat[], callable: readonly string[]): string | null {
  const recent = [...chats].sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
  for (const chat of recent) {
    const hit = chat.agentIds.find((id) => callable.includes(id))
    if (hit) return hit
  }
  return callable[0] ?? null
}

/** Teammates placed where the task goes (spec 041): `placed` is the place's agents; null: anywhere (no place yet). */
export function callable(agents: readonly Agent[], placed: readonly string[] | null): Agent[] {
  return agents.filter((a) => a.builtin == null && a.archivedAt === null && (placed === null || placed.includes(a.id)))
}

/** The agent a new task starts with: the lead (first callable agent) of the channel it comes from, else the agent used last. */
export function defaultAgent(channel: Chat | null, chats: readonly Chat[], callableIds: readonly string[]): string | null {
  return channel?.agentIds.find((id) => callableIds.includes(id)) ?? lastUsed(chats, callableIds)
}

// ---- the board's drop rules ------------------------------------------------------------------------------------

/** How many days back Todas and the board's Done column reach. */
const CLOSED_DAYS = 7
/** The most cards a board column draws; the rest are behind "See all" (the list). */
export const COLUMN_CAP = 20

/** The tasks closed in the last `CLOSED_DAYS` days, as the engine ordered them (newest first). */
export const recentlyClosed = (closed: readonly Task[], now: number): Task[] =>
  closed.filter((t) => (t.closedAt ?? t.updatedAt) >= now - CLOSED_DAYS * 86_400_000)

export interface Filters {
  /** The chat the list is narrowed to; null: every one. */
  channel: string | null
  agent: string | null
  /** What was typed in the search, matched against titles. */
  query?: string
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

export const keeps = (task: Task, filters: Filters): boolean =>
  (filters.channel === null || filters.channel === task.chatId) && (filters.agent === null || filters.agent === task.agentId) && plain(task.title).includes(plain(filters.query?.trim() ?? ""))

/**
 * What dropping a card on a column does. Cards move only to and from Done (the live columns follow what the agents do):
 * an open card on Done closes it; a closed card on a live column reopens it; an open card on another live column is
 * refused (the card springs back and the hint shows why); a closed card on Done is nothing.
 */
export type Drop = "close" | "reopen" | "refuse" | "none"
export function dropOn(cardClosed: boolean, columnDone: boolean): Drop {
  if (cardClosed !== columnDone) return columnDone ? "close" : "reopen"
  return columnDone ? "none" : "refuse"
}

/** Whether a column takes the card being dragged (outlined) or moves by itself (dimmed). */
export const columnTakes = (cardClosed: boolean, columnDone: boolean): boolean => cardClosed !== columnDone

// ---- suggestions -----------------------------------------------------------------------------------------------

/** A suggestion past its expiry is hidden on render; the engine drops it on the next read. */
export const suggestionExpired = (s: Pick<Suggestion, "expiresAt">, now: number): boolean => s.expiresAt != null && s.expiresAt <= now

/** The kinds that show a calendar mark in place of their service's tile (the detectors on meetings). */
export const CALENDAR_KINDS: ReadonlySet<string> = new Set(["meeting_soon", "meeting_ended"])

/** How long a suggestion stays: whole minutes left, rounded up. */
export const minutesLeft = (expiresAt: number, now: number): number => Math.ceil((expiresAt - now) / 60_000)

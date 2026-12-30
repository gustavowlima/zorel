// One card per request (spec 062): what a person asked, as the parts it became, read from the tasks, the chats' statuses and
// the open approvals the app already has. Pure and without React.
import { report, taskLinkOf } from "@zorel/client"
import { stateOf, waitOf, workChat } from "../../tasks/rules"
import type { Task } from "../../tasks/types"
import type { Approval, ChatStatus, Message, Wait } from "../types"

export type PartState = "queued" | "working" | "waiting" | "needs" | "ready" | "partial" | "blocked" | "failed" | "dropped"

export interface Part {
  task: Task
  state: PartState
  /** Who does it, then whoever else has a subtask of it. */
  agentIds: string[]
  subs: Task[]
  /** What its own chat asks the person, the oldest first; undefined: nothing. */
  approval: Approval | undefined
  /** The command its agent left running and waits for (spec 063). */
  wait: Wait | undefined
  /** Given after the request was first split, and not ready yet. */
  isNew: boolean
}

export interface Work {
  /** The person's message all of it came from. */
  id: string
  /** The agent that split it, and when it gave the first part: where the card goes. */
  by: string | null
  at: number
  title: string
  parts: Part[]
  /** Ready out of what counts (not a review, not a dropped part), and how far along, 0 to 100. */
  ready: number
  total: number
  percent: number
  ended: boolean
  startedAt: number
  endedAt: number
}

/** A task the agent wrote on the board for itself: the goal the parts are for, not a part. */
const isGoal = (task: Task) => task.taskChatId === null && task.agentId === task.byAgentId
const isReview = (task: Task) => task.kind === "review"
export const isDone = (task: Task) => task.closed === "done" || (task.closed === null && task.outcome === "done")

/** How much of a part is proven, 0 to 1: its subtasks, else what counts as done; whole only when it is ready. */
export function shareOf({ task, state, subs }: Part): number {
  if (state === "ready") return 1
  const [done, all] = subs.length ? [subs.filter(isDone).length, subs.length] : [(task.checks ?? []).filter((c) => c.proof).length, task.checks?.length ?? 0]
  return all ? done / all : 0
}

/** What the count and the bar are made of: not a review, not a dropped part. */
export const counts = (part: Part) => !isReview(part.task) && part.state !== "dropped"

/** Somebody, or a command they left running, is on it now. */
export const isMoving = (part: Part) => part.state === "working" || (!!part.wait && part.wait.until == null)

/** How long a part that is ready took; undefined for a review, or while its end isn't known. */
export const tookOf = ({ task, state }: Part) => (state === "ready" && !isReview(task) && task.closedAt ? task.closedAt - task.createdAt : undefined)

/** As steps: what is ready, what somebody is on, then what comes next, each in the order it was given. */
export const inSteps = (parts: readonly Part[]): Part[] => {
  const rank = (p: Part) => (p.state === "ready" ? 0 : isMoving(p) || p.approval ? 1 : 2)
  return parts.toSorted((a, b) => rank(a) - rank(b))
}

const MINUTE = 60_000
/** About how long is left at the pace so far, to the 5 minutes once it is 10 or more. Nothing before a tenth is done, or while nobody is on it: it would be a guess. */
export function leftOf({ percent, parts, startedAt }: Pick<Work, "percent" | "parts" | "startedAt">, now: number): number | undefined {
  if (percent < 10 || percent >= 100 || !parts.some(isMoving)) return undefined
  const left = ((now - startedAt) * (100 - percent)) / percent
  const step = left >= 10 * MINUTE ? 5 * MINUTE : MINUTE
  return Math.max(MINUTE, Math.round(left / step) * step)
}

function partStateOf(task: Task, approval: Approval | undefined, approvals: readonly Approval[], statuses: Readonly<Record<string, ChatStatus>>, running: readonly Wait[]): PartState {
  if (task.closed === "dropped") return "dropped"
  if (approval) return "needs"
  const state = stateOf(task, approvals, statuses, running)
  if (state === "done" || state === "yours") return "ready"
  if (state === "blocked" && task.outcome !== "blocked") return "failed"
  return state === "queued" && task.outcome === "partial" ? "partial" : state
}

/** One task as a part: `split` is when the reply that began the split ended (what is given after it is new). */
export function partOf(task: Task, { tasks, approvals, statuses, running = [] }: Pick<WorksInput, "tasks" | "approvals" | "statuses" | "running">, split = Number.POSITIVE_INFINITY): Part {
  const subs = task.taskChatId ? tasks.filter((x) => x.chatId === task.taskChatId && !isReview(x) && x.closed !== "dropped") : []
  const approval = task.taskChatId && task.closed === null ? approvals.filter((a) => a.chatId === task.taskChatId).sort((a, b) => a.createdAt - b.createdAt)[0] : undefined
  const state = partStateOf(task, approval, approvals, statuses, running)
  const wait = state === "waiting" ? waitOf(task, running) : undefined
  return { task, state, subs, approval, wait, agentIds: [...new Set([task.agentId, ...subs.map((x) => x.agentId)])], isNew: task.createdAt > split && state !== "ready" && state !== "dropped" }
}

/** The rounds of one review are one line: the last of each reviewer. */
const lastRounds = (tasks: readonly Task[]) => tasks.filter((x, i) => !isReview(x) || !tasks.some((y, j) => j > i && isReview(y) && y.agentId === x.agentId && y.byAgentId === x.byAgentId))

interface WorksInput {
  chatId: string
  /** Every task of the chat's requests, oldest first, their own tasks too. */
  tasks: readonly Task[]
  messages: readonly Message[]
  approvals: readonly Approval[]
  statuses: Readonly<Record<string, ChatStatus>>
  /** The commands agents left running, in any chat. */
  running?: readonly Wait[]
}

/** The requests of this chat that became two parts or more, oldest first. One hand-off alone stays the line it is. */
export function worksOf({ chatId, tasks, messages, approvals, statuses, running }: WorksInput): Work[] {
  const reported = new Map(messages.flatMap((message) => { const id = foldable(message); return id ? [[id, message.at] as const] : [] }))
  const byRequest = new Map<string, Task[]>()
  for (const x of tasks) if (x.chatId === chatId && x.requestId) byRequest.set(x.requestId, [...(byRequest.get(x.requestId) ?? []), x])
  return [...byRequest].flatMap(([id, all]): Work[] => {
    const given = lastRounds(all.filter((x) => !isGoal(x)))
    const [first] = given
    if (!first || given.filter((x) => !isReview(x)).length < 2) return []
    // The split ends with the reply that began it; what is given after that is new.
    const split = messages.find((x) => x.role === "assistant" && x.agentId === first.byAgentId && x.at >= first.createdAt)?.at ?? Number.POSITIVE_INFINITY
    const parts = given.map((task) => partOf(task, { tasks, approvals, statuses, running }, split))
    const counted = parts.filter(counts)
    const ready = counted.filter((p) => p.state === "ready").length
    const reviewing = parts.some((p) => isReview(p.task) && ["queued", "working", "waiting", "needs"].includes(p.state))
    const asked = messages.find((x) => x.id === id)
    return [{
      id, by: first.byAgentId, at: first.createdAt, parts, ready,
      title: (all.find(isGoal)?.title ?? oneLine(asked?.text ?? "")) || first.title,
      total: counted.length,
      percent: counted.length ? Math.floor((100 * counted.reduce((sum, p) => sum + shareOf(p), 0)) / counted.length + 1e-9) : 100,
      ended: ready === counted.length && !reviewing,
      startedAt: asked?.at ?? first.createdAt,
      endedAt: Math.max(...parts.map((p) => (p.task.taskChatId ? reported.get(p.task.taskChatId) : undefined) ?? p.task.closedAt ?? p.task.updatedAt))
    }]
  })
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** The task a teammate's report is about: what the card shows instead of the message. Its question to another agent stays. */
export const foldable = (message: Pick<Message, "role" | "text">): string | undefined =>
  message.role === "assistant" && !message.text.startsWith('Question about "') ? taskLinkOf(message.text) : undefined

/** What came of the task whose own chat is `taskChatId`, in its teammate's words: its last report here. */
export function resultOf(messages: readonly Message[], taskChatId: string): { text: string; evidence: string } | undefined {
  const last = messages.findLast((x) => foldable(x) === taskChatId)?.text
  if (last === undefined) return undefined
  const read = report(last)
  return read ? { text: read.result, evidence: read.evidence } : { text: last.slice(0, last.lastIndexOf("[")).trim(), evidence: "" }
}

/** What of a part is asked of the person, the longest wait first, among these requests. */
export const askedIn = (works: readonly Work[]) => works.flatMap((w) => w.parts.flatMap((p) => (p.approval ? [{ approval: p.approval, about: p.task.title }] : []))).sort((a, b) => a.approval.createdAt - b.approval.createdAt)

/** The task chats whose hand-off line and report the cards stand for. */
export const foldedOf = (works: readonly Work[]): ReadonlySet<string> => new Set(works.flatMap((w) => w.parts.flatMap((p) => (p.task.taskChatId ? [workChat(p.task)] : []))))

// Spec 066: everything a team did for one request of the person, as parts: who asked whom, how each stands, its time, its
// cost and what came of it. The chat's own turns (rounds by mention) and the tasks handed out, which run in chats of their
// own, theirs too. `teamOf` reads it, only from chats the caller may see; `partsOf` is pure.
import type { FileChange, Step, TracePart } from "@zorel/contracts"
import { artifactsOf } from "@zorel/contracts/chat-text"
import { Effect } from "effect"
import type { Repository, TurnRow } from "#server/db"
import type { tasks } from "#server/schema"

type TaskRow = typeof tasks.$inferSelect
type Reply = { readonly turnId: string | null; readonly text: string; readonly changes: ReadonlyArray<FileChange>; readonly steps: ReadonlyArray<Step> }
/** Who asked for a turn that no round links: the turn it came from, when known, and its agent. */
export type Asker = { readonly turnId: string | null; readonly agentId: string | null }
export type Team = { readonly parts: ReadonlyArray<TracePart>; readonly turns: ReadonlyArray<TurnRow>; readonly askers: ReadonlyMap<string, Asker>; readonly later: ReadonlySet<string> }

const RESULT_MAX = 6000

/** The time these stretches cover, each moment once. */
export function covered(spans: ReadonlyArray<readonly [number, number]>): number {
  let [sum, until] = [0, Number.NEGATIVE_INFINITY]
  for (const [from, to] of spans.toSorted((a, b) => a[0] - b[0])) {
    sum += Math.max(0, to - Math.max(from, until))
    until = Math.max(until, to)
  }
  return sum
}

interface Found {
  readonly chatId: string // where the person's request (or the task being looked at) is
  readonly tasks: ReadonlyArray<TaskRow> // only those of chats the caller sees, oldest first
  readonly turns: ReadonlyArray<TurnRow>
  readonly replies: ReadonlyArray<Reply> // oldest first
  /** Chats where an agent waits without a turn: for its asker's answer, or for a command it left running (chat, agent). */
  readonly waiting: ReadonlyArray<{ readonly chatId: string; readonly agentId: string | null }>
}

type Node = { id: string; agentId: string | null; chatId: string; task: TaskRow | undefined; parentId: string | null; at: number; turns: TurnRow[]; checks: TracePart["checks"]; goal: string }

export function partsOf({ chatId, tasks, turns, replies, waiting }: Found, now: number): Team {
  const sorted = turns.toSorted((a, b) => a.createdAt - b.createdAt)
  const owner = new Map(tasks.flatMap((t) => (t.taskChatId ? [[t.taskChatId, t] as const] : [])))
  // An agent in a chat is one part, however many turns it takes there; the one a task's chat is for is that task.
  const keyOf = (chat: string, agentId: string | null) => (owner.get(chat)?.agentId === agentId ? owner.get(chat)!.id : `${chat}:${agentId}`)
  const byId = new Map(turns.map((t) => [t.id, t]))
  const taskById = new Map(tasks.map((t) => [t.id, t]))
  const nodes = new Map<string, Node>()
  const add = (n: Omit<Node, "turns" | "checks" | "goal" | "id"> & { id: string }) => nodes.set(n.id, { turns: [], checks: n.task?.checks ?? [], goal: "", ...n })

  for (const t of tasks) if (t.taskChatId) add({ id: t.id, agentId: t.agentId, chatId: t.taskChatId, task: t, parentId: keyOf(t.chatId, t.byAgentId), at: t.createdAt })
  for (const t of sorted) {
    const id = keyOf(t.chatId, t.agentId)
    const asked = t.taskId ? taskById.get(t.taskId) : undefined // the task its mention opened
    if (!nodes.has(id)) {
      const from = t.roundOf ? byId.get(t.roundOf) : undefined
      const by = from ? from.agentId : (asked?.byAgentId ?? undefined)
      // Called by nobody here: the person did, or, in a task's own chat, it is that task's.
      add({ id, agentId: t.agentId, chatId: t.chatId, task: asked, parentId: by === undefined ? (owner.get(t.chatId)?.id ?? null) : keyOf(t.chatId, by), at: t.createdAt })
    }
    const node = nodes.get(id)!
    node.turns.push(t)
    if (asked && node.task !== asked) Object.assign(node, { task: asked, checks: [...node.checks, ...asked.checks] })
  }
  const called = new Set(turns.map((t) => t.taskId))
  for (const t of tasks) {
    if (t.taskChatId || called.has(t.id) || t.byAgentId === null || t.closed === "dropped") continue
    const own = nodes.get(keyOf(t.chatId, t.agentId))
    // What an agent wrote down for itself is its goal, not a part.
    if (t.agentId === t.byAgentId) {
      if (own) Object.assign(own, { goal: own.goal || t.title, checks: [...own.checks, ...t.checks] })
    } else add({ id: t.id, agentId: t.agentId, chatId: t.chatId, task: t, parentId: keyOf(t.chatId, t.byAgentId), at: t.createdAt })
  }

  // The first to start leads. Whoever asked but isn't here (it left, or its turn is from before) counts as the lead; and
  // nobody is above itself, however the asking went around.
  const all = [...nodes.values()].toSorted((a, b) => a.at - b.at)
  const lead = all.find((n) => n.chatId === chatId && n.parentId === null) ?? all[0]
  for (const n of all) if (n.parentId !== null && !nodes.has(n.parentId)) n.parentId = n === lead ? null : lead!.id
  for (const n of all) {
    const seen = new Set([n.id])
    for (let up = n.parentId; up !== null; up = nodes.get(up)!.parentId) {
      if (seen.has(up)) {
        n.parentId = null
        break
      }
      seen.add(up)
    }
  }
  const kids = new Map<string | null, Node[]>()
  for (const n of all) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n])

  const parts: TracePart[] = []
  const walk = (n: Node): { spans: Array<readonly [number, number]>; live: boolean; left: boolean } => {
    const at = parts.push(undefined as never) - 1 // its place: before what it asked for
    const below = (kids.get(n.id) ?? []).map(walk)
    const ran = n.turns.filter((t) => t.startedAt !== null)
    const spans = [...ran.map((t) => [t.startedAt!, t.endedAt ?? now] as const), ...below.flatMap((b) => b.spans)]
    const left = below.some((b) => b.left)
    const own = stateOf(n, below.some((b) => b.live) || waiting.some((w) => w.chatId === n.chatId && (w.agentId === null || w.agentId === n.agentId)))
    // It stopped with something it handed out still not started: not all of it is done.
    const state = own === "done" && left && n.task?.closed !== "done" ? "partial" : own
    const ids = new Set(n.turns.map((t) => t.id))
    const said = replies.filter((r) => r.turnId !== null && ids.has(r.turnId))
    const ended = state !== "queued" && state !== "running"
    const sum = (f: (t: TurnRow) => number) => n.turns.reduce((total, t) => total + f(t), 0)
    parts[at] = {
      id: n.id, agentId: n.agentId, parentId: n.parentId, chatId: n.chatId, title: n.task?.title ?? n.goal, review: n.task?.kind === "review", state,
      turnIds: n.turns.map((t) => t.id), workedMs: covered(spans),
      cost: sum((t) => t.cost ?? 0), inputTokens: sum((t) => t.inputTokens), outputTokens: sum((t) => t.outputTokens),
      checks: n.checks, detail: n.task?.detail ?? null,
      result: ended ? (said.findLast((r) => r.text.trim())?.text.slice(0, RESULT_MAX) ?? null) : null,
      changes: filesOf(said), artifacts: artifactsOf(said.flatMap((r) => r.steps)), error: state === "failed" ? (n.turns.at(-1)?.error ?? null) : null
    }
    return { spans, live: state === "running" || (state === "queued" && n.turns.length > 0), left: left || state === "queued" }
  }
  for (const root of kids.get(null) ?? []) walk(root)

  // A task's first turn was asked by its asker's latest turn before it.
  const askers = new Map<string, Asker>()
  for (const [id, t] of owner) {
    const first = nodes.get(t.id)?.turns[0]
    if (first && t.byAgentId && id !== chatId) askers.set(first.id, { turnId: sorted.findLast((x) => x.chatId === t.chatId && x.agentId === t.byAgentId && x.createdAt <= t.createdAt)?.id ?? null, agentId: t.byAgentId })
  }
  return { parts, turns, askers, later: new Set(all.flatMap((n) => n.turns.slice(1).filter((t) => !t.roundOf).map((t) => t.id))) }
}

function stateOf({ task, turns }: Node, moving: boolean): TracePart["state"] {
  const last = turns.at(-1)
  if (turns.some((t) => t.state === "running") || moving) return "running"
  if (last?.state === "queued") return turns.length > 1 ? "running" : "queued"
  if (task?.closed === "dropped" || last?.state === "interrupted") return "stopped"
  if (last?.state === "failed" || (task?.closed === null && task.outcome === "blocked")) return "failed"
  if (task?.closed === null && task.outcome === "partial") return "partial"
  return last || task?.closed === "done" ? "done" : "queued"
}

/** Each file once, with all that was done to it. */
function filesOf(replies: ReadonlyArray<Reply>): FileChange[] {
  const files = new Map<string, FileChange>()
  for (const c of replies.flatMap((r) => r.changes)) {
    const was = files.get(c.path)
    files.set(c.path, was ? { path: c.path, added: was.added + c.added, removed: was.removed + c.removed, status: c.status === "modified" ? was.status : c.status } : c)
  }
  return [...files.values()]
}

/**
 * The team behind this turn, or undefined when one agent did it all. It starts at the turn's own chat and goes down: a
 * task's chat shows that task and what it handed out, not who asked for it. A task in a chat the caller can't see is left
 * out whole, with all that came of it.
 * shortcut: a routine's turns carry no request, so they keep the round alone; and an earlier task a new request goes on
 * with (continues) shows in the request it was first given in. Linking hand-offs to the turn that made them would cover both.
 */
export const teamOf = (store: Repository, row: TurnRow, sees: (chatId: string) => Effect.Effect<boolean>, now: number) =>
  Effect.gen(function* () {
    if (!row.requestId) return undefined
    const given = yield* store.tasksOfRequest(row.requestId)
    const mine: TaskRow[] = []
    const own = given.find((t) => t.taskChatId === row.chatId)
    if (own) mine.push(own)
    const chats = [row.chatId]
    // for…of goes on with the chats found on the way; the list read above bounds it.
    for (const chat of chats)
      for (const t of given) {
        if (t.chatId !== chat || t === own) continue
        if (t.taskChatId) {
          if (chats.includes(t.taskChatId) || !(yield* sees(t.taskChatId))) continue
          chats.push(t.taskChatId)
        }
        mine.push(t)
      }
    const turns = yield* store.turnsOfRequest(row.requestId, chats)
    const [replies, questions, waits] = yield* Effect.all([store.repliesOf(chats, turns[0]?.createdAt ?? now), store.pendingQuestions(), store.openWaits()])
    const waiting = [...questions.map((q) => ({ chatId: q.chatId, agentId: null })), ...waits.filter((w) => w.state === "running").map((w) => ({ chatId: w.chatId, agentId: w.agentId }))]
    const team = partsOf({ chatId: row.chatId, tasks: mine, turns, replies, waiting }, now)
    return team.parts.length > 1 ? team : undefined
  })

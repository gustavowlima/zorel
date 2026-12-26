// The chat's own rules (crates/zorel-model trace.rs and steps.rs, screens/chat task.rs, feed.rs and reply.rs): which rows
// the timeline has, how a reply ended, what the trace chip counts, a teammate's report, a decided request in words.
// Pure and without React, so each is tested alone.
import { ASK_TOOL_NAME, type BudgetPeriod } from "@zorel/client"
import { t } from "@zorel/i18n"
import { optionsOf } from "../../../shell/rules"
import { PERIOD_WORD } from "../../agents/budget-period"
import { m } from "../messages"
import type { Agent, Approval, ChatState, ChatStatus, Memory, Message, Note, ProviderAccount, ModelInfo, Receipt, Step, WorkStep } from "../types"
import { agentName, handleOf, joinNames, mentions, switchText } from "./labels"
import { readQuote } from "./quote"

const lastIndex = <T>(items: ReadonlyArray<T>, test: (item: T) => boolean): number => {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i]!)) return i
  return -1
}
export const findLast = <T>(items: ReadonlyArray<T>, test: (item: T) => boolean): T | undefined => items[lastIndex(items, test)]

/** A reply continues the previous one (no face, no name) when the same agent answers within this. */
const CONTINUES_MS = 5 * 60 * 1000
/** The tool an agent passes with ("nothing to add"): the contract's PASS_TOOL_NAME. */
const PASS_TOOL = "zorel_pass"

/** Every reply at work is stopped on a card the person must answer (and none is queued): Stop has nothing to stop, the card is the way on. */
export const waitsOnCard = (chat: Pick<ChatState, "pending" | "lives" | "approvals">): boolean =>
  chat.pending === 0 && chat.lives.length > 0 && chat.lives.every((l) => chat.approvals.some((a) => a.turnId === l.turnId))

// ---------- the timeline's rows (feed.rs wanted_rows) ----------

export type Row =
  | { kind: "message"; key: string; index: number }
  | { kind: "note"; key: string; index: number }
  | { kind: "memory"; key: string; id: string }
  | { kind: "handoff"; key: string; id: string }
  | { kind: "live"; key: string; turnId: string }
  | { kind: "summary"; key: string }
  | { kind: "empty"; key: string }
  | { kind: "request"; key: string; id: string }

interface RowsInput {
  chat: Pick<ChatState, "messages" | "notes" | "lives" | "approvals">
  chatId: string
  /** The chat's summary of its earlier messages (blank: none). */
  summary: string
  memories: ReadonlyArray<Memory>
  /** The tasks handed from this chat (task chats whose parent it is), each placed by when it was created. */
  handoffs?: ReadonlyArray<HandOff>
}

/** A task chat handed from this chat: its id and when the hand-off happened. */
export interface HandOff {
  id: string
  createdAt: number
}

/** The task chats whose parent is `chatId`, as hand-offs (any order). */
export const handoffsOf = (chats: ReadonlyArray<{ id: string; parentId: string | null; createdAt: number }>, chatId: string): HandOff[] =>
  chats.filter((c) => c.parentId === chatId).map((c) => ({ id: c.id, createdAt: c.createdAt }))

/** What an agent kept from this chat on its own and did not forget: a fact it saved here (a memory the engine extracted by itself stays on Memory). */
const keptHere = (memory: Memory, chatId: string): boolean =>
  !!memory.agentId && memory.chatId === chatId && memory.kind === "fact" && memory.origin === "auto" && memory.state !== "forgotten"

/** The open agent proposal: the latest `zorel_create_agent` request (any agent may propose, always through this card). */
export const proposalOf = (approvals: ReadonlyArray<Approval>): Approval | undefined => findLast(approvals, (a) => a.tool === "zorel_create_agent")

/** A memory kept mid-turn goes under the reply that kept it (a reply is stamped when it ends, after the memory). */
const underReply = (messages: ReadonlyArray<Message>, memory: Memory): number => {
  const reply = messages.find((m) => m.role === "assistant" && m.agentId === memory.agentId && m.at >= memory.createdAt)
  return reply ? reply.at + 0.5 : memory.createdAt
}

/** Messages, notes and the memories learned here in time order, then the turns that run, then the requests whose reply isn't here. */
export function wantedRows({ chat, chatId, summary, memories, handoffs = [] }: RowsInput): Row[] {
  const timed: { at: number; row: Row }[] = [
    ...chat.messages.map((message, index) => ({ at: message.at, row: { kind: "message", key: message.id, index } as Row })),
    ...chat.notes.map((note, index) => ({ at: note.at, row: { kind: "note", key: `note-${index}`, index } as Row })),
    ...handoffs.map((h) => ({ at: h.createdAt, row: { kind: "handoff", key: `handoff-${h.id}`, id: h.id } as Row })),
    ...memories.filter((memory) => keptHere(memory, chatId)).map((memory) => ({ at: underReply(chat.messages, memory), row: { kind: "memory", key: `memory-${memory.id}`, id: memory.id } as Row }))
  ]
  timed.sort((a, b) => a.at - b.at)
  const rows: Row[] = [...timed.map((x) => x.row), ...chat.lives.map((live): Row => ({ kind: "live", key: live.turnId, turnId: live.turnId }))]
  if (summary.trim()) rows.unshift({ kind: "summary", key: "summary" })
  for (const a of chat.approvals) if (!chat.lives.some((live) => live.turnId === a.turnId)) rows.push({ kind: "request", key: `request-${a.id}`, id: a.id })
  return rows.length === 0 ? [{ kind: "empty", key: "empty" }] : rows
}

/** A message as one plain line: no markdown marks or list dashes, whitespace collapsed, cut at `max` characters. */
const plainLine = (text: string, max: number): string => {
  const line = text.replace(/```[\s\S]*?```/g, " ").replace(/[*_`#>]+/g, "").replace(/^\s*[-+]\s+/gm, "").replace(/\s+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** The landmarks of a long thread: each question you asked (its text) with the start of the first answer to it. Keyed by the message, which is its row's key. */
export function turnMarks(messages: ReadonlyArray<Message>): Array<{ id: string; title: string; preview?: string }> {
  return messages.flatMap((message, i) => {
    const title = message.role === "user" ? plainLine(readQuote(message.text).text, 120) : ""
    if (title === "") return []
    const answer = messages.slice(i + 1).find((next) => next.role === "assistant" || next.role === "user")
    const preview = answer?.role === "assistant" ? plainLine(answer.text, 160) : ""
    return [preview === "" ? { id: message.id, title } : { id: message.id, title, preview }]
  })
}

/** Whether a reply continues the previous one: the same agent answers within five minutes, with no failover move in between. */
export const continues = (messages: ReadonlyArray<Message>, i: number): boolean => {
  const previous = messages[i - 1]
  const message = messages[i]
  return !!previous && !!message && previous.role === "assistant" && previous.agentId === message.agentId && message.at - previous.at < CONTINUES_MS && message.switches.length === 0
}

/** Who answers the next message: the teammate the last message of yours named, when it was the one that answered. */
export function followUpName(messages: ReadonlyArray<Message>, agents: ReadonlyArray<Pick<Agent, "id" | "name">>, memberIds: ReadonlyArray<string>): string | undefined {
  const last = lastIndex(messages, (message) => message.role === "user")
  if (last < 0) return undefined
  const answered = findLast(messages.slice(last + 1), (message) => message.role !== "user")?.agentId
  if (!answered) return undefined
  const named = mentions(messages[last]!.text.toLowerCase())
  const teammate = memberIds.slice(1).map((id) => agents.find((agent) => agent.id === id)).find((agent) => agent?.id === answered && named.includes(handleOf(agent.name)))
  return teammate?.name
}

// ---------- a turn's steps (steps.rs) ----------

/** How a turn ended, from its error: stopped, cancelled, restarted, a limit (warning), or a failure (danger). The budget's
 *  message names the agent's period; when the agent is not known (`period` undefined) it names none. */
export function ending(error: string | null | undefined, period: BudgetPeriod | undefined): { tone: "warning" | "danger"; text: string } | undefined {
  if (!error) return undefined
  const codes: Record<string, () => string> = {
    cancelled: () => t("chat.cancelled"),
    server_restarted: () => t("chat.serverRestarted"),
    reply_limit: () => t("chat.replyLimit"),
    budget_limit: () => (period ? t("chat.budgetLimit", { period: t(PERIOD_WORD[period]) }) : t("chat.budgetLimitNoPeriod"))
  }
  const known = codes[error]
  if (known) return { tone: "warning", text: known() }
  if (error === "interrupted" || error.startsWith("interrompido")) return { tone: "warning", text: t("chat.interrupted") }
  return { tone: "danger", text: error }
}

/** What a decided tool call ran, for its receipt: its command or the path it touched, else the tool's name. */
export function commandOf(tool: string, args: string): string {
  try {
    const value = JSON.parse(args) as Record<string, unknown>
    for (const key of ["command", "cmd", "file_path", "path"]) if (typeof value[key] === "string") return value[key] as string
  } catch {
    // arguments that are not JSON: the tool's name stands
  }
  return tool
}

/**
 * Where each decision shows: on the step it was about, by the step's id or (an engine's own request names no step) by its
 * command or tool. `loose` ones have no step to sit on.
 */
export function placeReceipts<S extends Step | WorkStep>(receipts: ReadonlyArray<Receipt>, steps: ReadonlyArray<S>): { on: ReadonlyMap<S, Receipt>; loose: Receipt[] } {
  const on = new Map<S, Receipt>()
  const loose: Receipt[] = []
  // Only the start: a saved step keeps the first 300 characters of its command.
  const start = (text: string | undefined) => (text ?? "").trim().slice(0, 200)
  for (const receipt of receipts) {
    const { stepId, tool, args } = receipt.approval
    const asked = start(commandOf(args, args))
    const free = steps.filter((s) => !on.has(s))
    const step =
      free.find((s) => "id" in s && s.id === stepId) ??
      free.find((s) => asked !== "" && (start(s.detail) === asked || ("args" in s && start(s.args) === asked))) ??
      free.find((s) => s.tool === tool)
    if (step) on.set(step, receipt)
    else loose.push(receipt)
  }
  return { on, loose }
}

const AGENT_TOOLS = ["zorel_create_agent", "zorel_update_agent"]
/** The title of a step that made or changed agents, in the app's language (`detail` holds their names); undefined for any other. */
export function agentStep({ tool, detail }: { tool: string | null; detail?: string | undefined }): string | undefined {
  if (!tool || !AGENT_TOOLS.includes(tool)) return undefined
  const create = tool === "zorel_create_agent"
  if (!detail) return m(create ? "createdAgents" : "changedAgent") // saved before the names were kept
  return create ? t(detail.includes(", ") ? "approval.newTeam" : "approval.newAgent", { name: detail, names: detail }) : t("approval.changesTo", { name: detail })
}

/** The tail of a growing text, at most `max` characters, starting at a word, on one line. */
export function lastWords(text: string, max: number): string {
  const flat = text.split(/\s+/).filter(Boolean).join(" ")
  const chars = [...flat]
  if (chars.length <= max) return flat
  const tail = chars.slice(chars.length - max).join("")
  const space = tail.indexOf(" ")
  return space < 0 ? tail : `…${tail.slice(space + 1)}`
}

/** The steps that are work in a saved reply (not Zorel's timing rows). */
export const workOf = (steps: ReadonlyArray<Step>): Step[] => steps.filter((s) => s.tool !== "thought" && s.tool !== "reply")

/** A question's tool (zorel_ask_user): its step is the question and the answer, shown as a card in the reply. Servers name it exactly. */
export const isAskTool = (tool: string | null | undefined): boolean => tool === ASK_TOOL_NAME

/** A question the agent asked and what the person answered. `answer` is "" for a skipped question (an expired one is kept the same way). */
export interface Asked {
  id: string
  question: string
  /** What it offered to choose from; only a saved step carries them (a live one's are in its request). */
  options: string[]
  answer: string
}

/**
 * The one reading of a question's step, saved (`Step`) or live (`WorkStep`), for both renderers: undefined unless the step is a
 * finished question with its text (one still waiting is the card above, and an old step without a title has none to show).
 * A saved step has no id of its own: `id` is the one the caller names for it.
 */
export function askedOf(step: Step | WorkStep, id = ""): Asked | undefined {
  if (!isAskTool(step.tool) || step.status === "running" || step.status === "waiting") return undefined
  const question = (step.title ?? "").trim()
  if (question === "") return undefined
  const answer = step.status !== "ok" ? "" : "output" in step ? step.output : step.result
  return { id: "id" in step ? step.id : id, question, options: "args" in step ? optionsOf(step) : [], answer }
}

export type Cut<S> = { kind: "steps"; steps: S[] } | { kind: "asked"; asked: Asked } | { kind: "decided"; items: { receipt: Receipt; step: S }[] }

/** A run of steps cut at what the person answered: a question (as `asked`) and the requests (as `decided`, those in a row together) come out on their own, the rest stay runs. `idOf` names a saved step. */
export function cutAtAnswers<S extends Step | WorkStep>(steps: ReadonlyArray<S>, idOf: (step: S) => string, receipts: ReadonlyMap<S, Receipt> = new Map()): Cut<S>[] {
  const parts: Cut<S>[] = []
  for (const step of steps) {
    const asked = askedOf(step, idOf(step))
    const last = parts.at(-1)
    const receipt = receipts.get(step)
    if (receipt) {
      if (last?.kind === "decided") last.items.push({ receipt, step })
      else parts.push({ kind: "decided", items: [{ receipt, step }] })
    } else if (asked) parts.push({ kind: "asked", asked })
    else if (last?.kind === "steps") last.steps.push(step)
    else parts.push({ kind: "steps", steps: [step] })
  }
  return parts
}

/** The text a live reply shows: its first `shown` characters (UTF-16 units, as the reducer's step offsets count them). */
export const shownText = (text: string, shown: number): string => {
  if (text.length <= shown) return text
  const cut = text.charCodeAt(shown - 1) >= 0xd800 && text.charCodeAt(shown - 1) <= 0xdbff ? shown + 1 : shown // never half a surrogate pair
  return text.slice(0, cut)
}

/** The next count of characters on screen: a few frames per delta rather than a jump (the web's six). */
const REVEAL_FRAMES = 6
export const revealStep = (shown: number, total: number): number => (shown >= total ? total : shown + Math.max(1, Math.ceil((total - shown) / REVEAL_FRAMES)))

// ---------- notes between messages (reply.rs note_text) ----------

export interface Names {
  agents: ReadonlyArray<Pick<Agent, "id" | "name">>
  accounts: ReadonlyArray<ProviderAccount>
  models: ReadonlyArray<ModelInfo>
}

type Handoff = Extract<Note, { kind: "handoff" }>
const STOP_TEXT: Record<string, (to: string) => string> = {
  mentions: (to) => m("stopMentions", { to }),
  repeat: () => t("chat.stopRepeat"),
  stall: () => t("chat.stopStall"),
  same: () => m("stopSame"),
  time: () => m("stopTime"),
  budget: () => t("chat.stopBudget")
}
const handoffText = (note: Handoff, names: Names): string => {
  const to = note.to.map((id) => agentName(names.agents, id)).join(", ")
  const from = agentName(names.agents, note.from)
  if (note.via === "limit") return note.stop ? STOP_TEXT[note.stop]!(to) : t("chat.chainStopped") // an older engine's stop has no reason
  if (note.via === "reply") return t("chat.handedBack", { from, to })
  if (note.via === "route") return note.reason ? t("chat.routedWhy", { to, reason: note.reason }) : t("chat.routed", { to })
  return t("chat.handoff", { from, to })
}

/** A note in words. */
export const noteText = (note: Note, names: Names): string =>
  ({
    failover: () => switchText((note as Extract<Note, { kind: "failover" }>).switch, names.accounts, names.models),
    worktree: () => t("chat.ownCopy", { agent: agentName(names.agents, (note as Extract<Note, { kind: "worktree" }>).agentId), branch: (note as Extract<Note, { kind: "worktree" }>).branch }),
    handoff: () => handoffText(note as Handoff, names),
    continuing: () => t("failover.continues"),
    resumed: () => t("failover.resumed"),
    remembered: () => ""
  })[note.kind]()

/** A stop card: a hand-off chain that stopped on a limit (it offers Continue). */
export const isStop = (note: Note): note is Handoff => note.kind === "handoff" && note.via === "limit"

// ---------- a turn's trace (trace.rs) ----------

/** A pass: an agent's reply with no words whose one act was `zorel_pass`. It shows as a quiet line, no bubble. */
export const isPass = (message: Message): boolean => message.role === "assistant" && message.text.trim() === "" && message.steps.some((s) => s.tool === PASS_TOOL)

const isWork = (tool: string) => tool !== "thought" && tool !== "reply" && tool !== PASS_TOOL
/** The work steps of one reply (what the chip counts). */
export const workSteps = (message: Message): number => message.steps.filter((s) => isWork(s.tool)).length

export type Ending = "done" | "stopped" | "failed"
/** How a reply's turn ended, for the chip's dot. */
export function endingOf(error: string | null | undefined): Ending {
  if (!error) return "done"
  if (error === "interrupted" || error === "cancelled" || error.startsWith("interrompido")) return "stopped"
  if (["server_restarted", "reply_limit", "budget_limit"].includes(error)) return "done"
  return "failed"
}

/** The replies of the round a reply belongs to, in order: the asker's (its turn is the round's key) and every teammate's whose `roundOf` names that turn. */
export function round(messages: ReadonlyArray<Message>, i: number): number[] {
  const key = messages[i]?.roundOf ?? messages[i]?.turnId
  if (!key) return [i]
  const group = messages.flatMap((message, j) => (message.role === "assistant" && (message.turnId === key || message.roundOf === key) ? [j] : []))
  return group.length > 1 ? group : [i]
}

export interface Chip {
  agents: number
  steps: number
  replies: number
  errors: number
  spanMs: number | undefined
  ending: Ending
}

/** The chip of message `i`: its own steps, or its round's when it asked teammates. */
export function chip(messages: ReadonlyArray<Message>, i: number): Chip {
  const group = round(messages, i)
  const picked = group.map((j) => messages[j]!)
  // A message's `at` is when it was saved: it started `durationMs` before.
  const spans = picked.flatMap((message) => (message.durationMs === null ? [] : [{ start: message.at - message.durationMs, end: message.at }]))
  const endings = picked.map((message) => endingOf(message.error))
  const failedSteps = picked.reduce((sum, message) => sum + message.steps.filter((s) => isWork(s.tool) && s.status === "error").length, 0)
  const errors = failedSteps + endings.filter((e) => e === "failed").length
  return {
    agents: new Set(picked.map((message) => message.agentId)).size,
    steps: picked.reduce((sum, message) => sum + workSteps(message), 0),
    replies: group.length,
    errors,
    spanMs: spans.length ? Math.max(...spans.map((s) => s.end)) - Math.min(...spans.map((s) => s.start)) : undefined,
    ending: errors > 0 ? "failed" : endings.includes("stopped") ? "stopped" : "done"
  }
}

/** Whether a row's title matches the search (case-insensitive); an empty search keeps every row. */
export const matchesQuery = (title: string, query: string): boolean => {
  const q = query.trim().toLowerCase()
  return q === "" || title.toLowerCase().includes(q)
}

/** After a chain stopped at `at`: the first person message that followed it, if any (the card is done then). */
export const continuedAfter = (messages: ReadonlyArray<Message>, at: number): Message | undefined => messages.find((message) => message.role === "user" && message.at >= at)

/** The message the card's Continue sends: each waiting agent's @handle, then the localized "go on". */
export const continueText = (handles: ReadonlyArray<string>, goOn: string): string => `${handles.map((h) => `@${h}`).join(" ")} ${goOn}`

/** Who still waits on a stop card: the agents it held back that are members, named in words. */
export const waitingNames = (to: ReadonlyArray<string>, memberIds: ReadonlyArray<string>, agents: ReadonlyArray<Pick<Agent, "id" | "name">>): string[] =>
  to.filter((id) => memberIds.includes(id)).flatMap((id) => agents.filter((a) => a.id === id).map((a) => a.name))
export { joinNames }

// ---------- a teammate's report on a task (task.rs) ----------

type ReportStatus = "done" | "partial" | "blocked"
export interface Report {
  status: ReportStatus
  result: string
  evidence: string
  task: string
}

const tidy = (text: string) => text.trim().replace(/[.;,]+$/, "").trim()

/** A teammate's report, when the text keeps the shape "Status: … Result: … Evidence: …" and ends with the task's link; anything else stays plain text. */
export function report(text: string): Report | undefined {
  const body = text.trimEnd()
  const open = body.lastIndexOf("](#/chat/")
  if (open < 0) return undefined
  const link = body.slice(open + 9)
  if (!link.endsWith(")")) return undefined
  const task = link.slice(0, -1)
  if (!/^[\p{L}\p{N}_-]+$/u.test(task)) return undefined
  const start = body.slice(0, open).lastIndexOf("[")
  if (start < 0) return undefined
  // Labels may come bold either way ("**Status:**" or "**Status**:").
  const head = body.slice(0, start).replaceAll("**", "")
  const status = /^\s*status\s*:\s*(done|partial|blocked)/i.exec(head)?.[1]?.toLowerCase() as ReportStatus | undefined
  if (!status) return undefined
  const result = /result\s*:/i.exec(head)
  if (!result) return undefined
  const after = head.slice(result.index + result[0].length)
  const evidence = /evidence/i.exec(after)
  if (!evidence) return { status, result: tidy(after), evidence: "", task }
  const rest = after.slice(evidence.index + evidence[0].length).trimStart()
  return { status, result: tidy(after.slice(0, evidence.index)), evidence: tidy(rest.startsWith(":") ? rest.slice(1) : rest), task }
}

/** The status the engine reports for a chat (waits and failed) in words, for the crew drawer. */
interface CrewActivity {
  kind: "working" | "needsYou" | "waitsFor" | "replied" | "never"
  doing?: string | undefined
  since?: number | null | undefined
  on?: ReadonlyArray<string> | undefined
  at?: number | undefined
}

/** What `agentId` is doing in this chat, read from its state. */
export function crewActivity(agentId: string, chat: Pick<ChatState, "messages" | "lives" | "approvals" | "status">): CrewActivity {
  const live = findLast(chat.lives, (l) => l.agentId === agentId)
  if (live) {
    if (chat.approvals.some((a) => a.agentId === agentId)) return { kind: "needsYou" }
    return { kind: "working", doing: findLast(live.steps, (s) => s.status === "running")?.title, since: live.startedAt }
  }
  const wait = (chat.status as ChatStatus | null)?.waits?.find((w) => w.agentId === agentId)
  if (wait) return { kind: "waitsFor", on: wait.on }
  const last = findLast(chat.messages, (message) => message.role === "assistant" && message.agentId === agentId)
  return last ? { kind: "replied", at: last.at } : { kind: "never" }
}

// ---------- find in the chat ----------

/** The indices of the messages whose text holds `query` (case and accents ignored), in order. Runs on the model, not on the rows on screen. */
export function findMessages(messages: ReadonlyArray<Message>, query: string): number[] {
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  const q = fold(query.trim())
  return q === "" ? [] : messages.flatMap((message, i) => (fold(message.text).includes(q) ? [i] : []))
}

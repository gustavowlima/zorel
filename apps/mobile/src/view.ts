// What the phone's screens show, as pure functions of the server's data (no business rules: the order of a list, who
// a line names, how a reply is laid out). Tested in view.test.ts.
import { type Agent, type Chat, isPassReply, isTeammate, type Memory, type Message, type Project, skillHandle, type Step, type Task, type TraceRow, type TraceTurn, type TraceWhy, workSteps } from "@zorel/contracts"
import type { TeamMember } from "@zorel/contracts/routes"
import { type AgentOverride, type Approval, ASK_TOOL_NAME, type ChainStop, ErrorCode, type ChatStatus, type Phrase, type ProposedAgent, type WorkStep } from "@zorel/contracts/events"
import type { ChatState, LiveTurn, Note, Receipt } from "@zorel/contracts/chat-state"
import { PICTURE_TYPES, pictureTypeOf } from "@zorel/contracts/files"
import { formatDuration, formatTime, locale, type MessageKey, phraseParams, t } from "@zorel/i18n"
import type { ModelChoice } from "@zorel/ui/model-picker"

// A file a message names: from the server it has a mime; a file still going out has only its name and local uri.
export type FileLike = { readonly name: string; readonly mime?: string | undefined }

const RASTER: ReadonlySet<string> = new Set(Object.values(PICTURE_TYPES)) // no SVG: it can run script, the phone doesn't draw it

// A raster picture by its mime, or by its name when the mime is missing.
export const isPicture = (f: FileLike): boolean => RASTER.has(f.mime || (pictureTypeOf(f.name) ?? ""))

// An agent's name by id, "Assistant" when it is gone or none is given.
export const agentName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, id: string | null | undefined): string => agents.find((a) => a.id === id)?.name ?? t("common.assistant")

// ---------- Recentes ----------

export type RowState = "waiting" | "running" | "failed"
export const rowState = (s: ChatStatus | undefined): RowState | undefined => (s && s.state !== "idle" ? s.state : undefined)

// Waiting on you first, then the ones at work, then by the last message (newest first; never written last).
export function orderRecent(chats: ReadonlyArray<Chat>, statuses: Readonly<Record<string, ChatStatus>>): Chat[] {
  const rank = (c: Chat) => {
    const s = statuses[c.id]?.state
    return s === "waiting" ? 0 : s === "running" ? 1 : 2
  }
  return chats.filter((c) => !c.parentId).sort((a, b) => rank(a) - rank(b) || (b.lastAt ?? -1) - (a.lastAt ?? -1))
}

// The face a row shows: the agent at work or waiting, else the chat's lead.
export const rowAgent = (c: Chat, s: ChatStatus | undefined, agents: ReadonlyArray<Agent>) => agents.find((a) => a.id === (s?.agentId ?? c.agentIds[0]))

// The preview with who wrote it: an agent's name ("Ana: …"); the person's own words go plain.
export function previewOf(c: Chat, agents: ReadonlyArray<Agent>): { by: string | undefined; text: string } | undefined {
  if (!c.preview) return undefined
  const by = c.previewAgentId ? agents.find((a) => a.id === c.previewAgentId)?.name : undefined
  return { by, text: c.preview }
}

// Chats waiting on the person: the dot on the menu button and its count.
export const waitingCount = (statuses: Readonly<Record<string, ChatStatus>>) => Object.values(statuses).filter((s) => s.state === "waiting").length

// ---------- who answers ----------

// The chat's agents in its order (the first leads and answers when no one is named), teammates only.
export const membersOf = (c: Pick<Chat, "agentIds">, agents: ReadonlyArray<Agent>) =>
  c.agentIds.flatMap((id) => {
    const a = agents.find((x) => x.id === id)
    return a && isTeammate(a) ? [a] : []
  })

// Nobody can answer: no agent at all, or (once the agents are known) none of them still a teammate. Sending is off.
export const nobodyAnswers = (c: Pick<Chat, "agentIds">, agents: ReadonlyArray<Agent>) =>
  c.agentIds.length === 0 || (agents.length > 0 && membersOf(c, agents).length === 0)

// For a new chat: the agent of the newest chat first (the one used last), then the other teammates.
export function newChatChoices(chats: ReadonlyArray<Chat>, agents: ReadonlyArray<Agent>): Agent[] {
  const team = agents.filter(isTeammate)
  const last = [...chats].sort((a, b) => (b.lastAt ?? -1) - (a.lastAt ?? -1)).find((c) => team.some((a) => a.id === c.agentIds[0]))
  const first = team.find((a) => a.id === last?.agentIds[0])
  return first ? [first, ...team.filter((a) => a !== first)] : team
}

// Someone other than the lead answers when the message names them first: "@ana …", as the server reads mentions.
export function addressed(text: string, to: Pick<Agent, "name"> | undefined, lead: Pick<Agent, "name"> | undefined): string {
  const body = text.trim()
  if (!to || !lead || to.name === lead.name) return body
  const handle = skillHandle(to.name)
  return new RegExp(`(^|\\s)@${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_-])`, "iu").test(body) ? body : `@${handle} ${body}`
}

// ---------- the conversation ----------

// What the person sent from this phone that the chat hasn't echoed yet. `seen`: the ids of the person's messages when
// it was sent, so the echo is the first new one with the same words (clocks never compared).
export type Outgoing = {
  readonly clientId: string
  readonly text: string
  readonly at: number
  readonly state: "sending" | "sent" | "failed"
  readonly seen: ReadonlyArray<string>
  readonly attachmentIds?: ReadonlyArray<string> | undefined
  readonly files?: ReadonlyArray<OutgoingFile> | undefined // for the bubble: a picture shows its local file while it goes
}

export type OutgoingFile = { readonly name: string; readonly mime?: string | undefined; readonly uri?: string | undefined }

export const unechoed = (outbox: ReadonlyArray<Outgoing>, messages: ReadonlyArray<Message>) =>
  outbox.filter((o) => o.state !== "sent" || !messages.some((m) => m.role === "user" && m.text === o.text && !o.seen.includes(m.id)))

// After a send, the files that never uploaded stay over the box with their error: they didn't go.
export const failedFiles = <F extends { readonly state: string }>(files: ReadonlyArray<F>) => files.filter((f) => f.state === "failed")

// The history the page loaded and the live snapshot (since the summary), each message once, oldest first.
export function mergeMessages(history: ReadonlyArray<Message>, live: ReadonlyArray<Message>): Message[] {
  const byId = new Map<string, Message>()
  for (const m of history) byId.set(m.id, m)
  for (const m of live) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => a.at - b.at)
}

// How a stopped or failed reply ends, for the line under it (an engine's own message reads as "failed").
export type Ending = "interrupted" | "cancelled" | "failed"
export function endingOf(m: Pick<Message, "role" | "error">): Ending | undefined {
  if (m.role !== "assistant" || !m.error) return undefined
  if (m.error === ErrorCode.cancelled) return "cancelled"
  if (m.error === ErrorCode.interrupted || m.error === ErrorCode.serverRestarted || m.error.startsWith("interrompido")) return "interrupted"
  return "failed"
}

// ---------- Pendências ----------

// Of the open approvals, the ones that wait on me and the ones that wait on someone else (spec 030 D5/D6).
export function splitMine<A extends Pick<Approval, "personId" | "chatId">>(approvals: ReadonlyArray<A>, me: string | undefined, chats: ReadonlyArray<Chat> | undefined) {
  const mine = (a: A) => mayDecide(a, me, chats?.find((c) => c.id === a.chatId))
  return { mine: approvals.filter(mine), others: approvals.filter((a) => !mine(a)) }
}

// What waits on the person in Notificações, newest first whatever its kind: requests and questions, and tasks in Sua vez.
export type WaitingItem =
  | { readonly kind: "approval"; readonly key: string; readonly at: number; readonly approval: Approval }
  | { readonly kind: "yourTurn"; readonly key: string; readonly at: number; readonly task: Task }
export function waitingItems(approvals: ReadonlyArray<Approval>, yourTurn: ReadonlyArray<Task>): WaitingItem[] {
  return [
    ...approvals.map((approval): WaitingItem => ({ kind: "approval", key: approval.id, at: approval.createdAt, approval })),
    ...yourTurn.map((task): WaitingItem => ({ kind: "yourTurn", key: task.id, at: task.updatedAt, task }))
  ].sort((a, b) => b.at - a.at)
}

// The server's words for a card, in the person's language; none when the catalog doesn't know the key (an older app).
export function phrase(p: Phrase | undefined): string | undefined {
  if (!p) return undefined
  const text = t(p.key as MessageKey, phraseParams(p.params))
  return text === p.key ? undefined : text
}

// A request in plain words: what the agent wants (else the summary), what approving does, the approve button's verb.
export function requestWords(a: Pick<Approval, "title" | "consequence" | "actionLabel" | "summary">) {
  return { title: phrase(a.title), summary: a.summary, consequence: phrase(a.consequence), action: phrase(a.actionLabel) }
}

// A question's suggested answers (zorel_ask_user: args {"options": [...]}).
export function questionOptions(a: Pick<Approval, "args">): string[] {
  try {
    const v = (JSON.parse(a.args) as { options?: unknown }).options
    return Array.isArray(v) ? v.filter((o): o is string => typeof o === "string" && o.trim() !== "") : []
  } catch {
    return []
  }
}

// What an agent asked the person, drawn in the reply that asked: a question with its answer ("": skipped, or nobody answered
// in time), a request already decided, and what still waits.
export type Ask =
  | { readonly kind: "asked"; readonly key: string; readonly question: string; readonly options: ReadonlyArray<string>; readonly answer: string }
  | { readonly kind: "decided"; readonly key: string; readonly receipt: Receipt }
  | { readonly kind: "open"; readonly key: string; readonly approval: Approval }
const open = (approval: Approval): Ask => ({ kind: "open", key: approval.id, approval })

// A reply's own: its questions come from its steps (also after a reload), the rest from the chat's lists, by turn.
export function asksOf(turnId: string | null, steps: ReadonlyArray<Step | WorkStep>, { approvals, receipts }: Pick<ChatState, "approvals" | "receipts">): Ask[] {
  if (!turnId) return []
  const mine = receipts.filter((r) => r.approval.turnId === turnId)
  const asked = steps.flatMap((s, i): Ask[] => {
    if (s.tool !== ASK_TOOL_NAME || s.status === "running" || s.status === "waiting" || !s.title) return []
    // A live step has no options: they are in its request.
    const from = "args" in s ? s : mine.find((r) => r.approval.stepId === s.id)?.approval
    return [{ kind: "asked", key: `${turnId}-${i}`, question: s.title, options: from ? questionOptions(from) : [], answer: s.status !== "ok" ? "" : "output" in s ? s.output : s.result }]
  })
  const decided = mine.filter((r) => r.approval.kind !== "question").map((receipt): Ask => ({ kind: "decided", key: receipt.approval.id, receipt }))
  return [...asked, ...decided, ...approvals.filter((a) => a.turnId === turnId).map(open)]
}

// The ones no reply on screen asked (a routine's step, a reply that only passed): on their own, when they were answered; what
// still waits has no time and goes last.
export function looseAsks(messages: ReadonlyArray<Message>, lives: ReadonlyArray<Pick<LiveTurn, "turnId">>, { approvals, receipts }: Pick<ChatState, "approvals" | "receipts">): { readonly at: number | undefined; readonly agentId: string | null; readonly ask: Ask }[] {
  const live = new Set(lives.map((l) => l.turnId))
  const drawn = new Set([...live, ...messages.filter((m) => m.role === "assistant" && !isPassReply(m)).map((m) => m.turnId)])
  return [
    ...receipts
      .filter((r) => !r.approval.turnId || !drawn.has(r.approval.turnId))
      .map((receipt) => {
        const a = receipt.approval
        const ask: Ask = a.kind === "question" ? { kind: "asked", key: a.id, question: a.summary, options: questionOptions(a), answer: receipt.reason ?? "" } : { kind: "decided", key: a.id, receipt }
        return { at: receipt.at ?? a.createdAt, agentId: a.agentId, ask }
      }),
    ...approvals.filter((a) => !a.turnId || !live.has(a.turnId)).map((a) => ({ at: undefined, agentId: a.agentId, ask: open(a) }))
  ]
}

// Newest first, so the request that just came in is on top.
export const byNewest = <T extends { createdAt: number }>(items: ReadonlyArray<T>): T[] => [...items].sort((a, b) => b.createdAt - a.createdAt)

// ---------- Home ----------

// The greeting's part of the day, from the phone's own hour.
export const partOfDay = (hour: number): "morning" | "afternoon" | "evening" => (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening")

// Working now: the chats an agent works in, the latest first (§5.3).
export function workingNow(chats: ReadonlyArray<Chat>, statuses: Readonly<Record<string, ChatStatus>>): Chat[] {
  return chats
    .filter((c) => statuses[c.id]?.state === "running")
    .sort((a, b) => (statuses[b.id]?.updatedAt ?? 0) - (statuses[a.id]?.updatedAt ?? 0))
}

// A project as a row: its own standalone channels (no parent), how many of them work now, and when it was last touched
// (its newest channel, or its creation when it has none). Projects come newest-touched first.
export type ProjectRow = { readonly project: Project; readonly channels: ReadonlyArray<Chat>; readonly working: number; readonly lastAt: number }
export function projectRows(projects: ReadonlyArray<Project>, chats: ReadonlyArray<Chat>, statuses: Readonly<Record<string, ChatStatus>>): ProjectRow[] {
  return projects
    .map((project) => {
      const channels = chats.filter((c) => c.projectId === project.id && !c.parentId)
      const times = channels.flatMap((c) => (c.lastAt === null ? [] : [c.lastAt]))
      return { project, channels, working: channels.filter((c) => statuses[c.id]?.state === "running").length, lastAt: times.length ? Math.max(...times) : project.createdAt }
    })
    .sort((a, b) => b.lastAt - a.lastAt)
}

// What Home draws under its title: its sections, or one "Start here" block when there's nothing in any of them yet.
export type HomeFeed = { readonly kind: "loading" } | { readonly kind: "start" } | { readonly kind: "sections"; readonly pending: boolean; readonly working: boolean; readonly recent: boolean }
export function homeFeed(f: { loaded: boolean; pending: number; working: number; recent: number }): HomeFeed {
  if (!f.loaded) return { kind: "loading" }
  if (f.pending + f.working + f.recent === 0) return { kind: "start" }
  return { kind: "sections", pending: f.pending > 0, working: f.working > 0, recent: f.recent > 0 }
}

// ---------- notes between messages (design spec §11.3) ----------

// "Ana and Rex", in the interface's language.
export function names(items: ReadonlyArray<string>): string {
  if (typeof Intl.ListFormat === "function") return new Intl.ListFormat(locale(), { type: "conjunction" }).format(items)
  return items.join(", ")
}

// A model's name without its provider ("claude-cli/opus" → "opus").
export const modelName = (id: string) => id.slice(id.lastIndexOf("/") + 1)

// One line for a handoff or a model switch; none for what the phone doesn't show (a worktree) or draws as a card (a
// kept memory). The faces are who passes and who takes.
export type NoteLine = { readonly from: string | null; readonly to: ReadonlyArray<string>; readonly text: string; readonly reason: string | undefined; readonly switch: boolean }
export function noteLine(note: Note, agents: ReadonlyArray<Pick<Agent, "id" | "name">>): NoteLine | undefined {
  const nameOf = (id: string | null) => agentName(agents, id)
  if (note.kind === "handoff") {
    const to = names(note.to.map(nameOf))
    // (A "limit" stop is no line: noteItem makes it a Continue card.)
    const text =
      note.via === "reply"
        ? t("chat.handedBack", { from: nameOf(note.from), to })
        : note.via === "route"
          ? note.reason
            ? t("chat.routedWhy", { to, reason: note.reason })
            : t("chat.routed", { to })
          : note.from
            ? t("chat.handoff", { from: nameOf(note.from), to })
            : t("mobile.chat.tookOver", { to })
    return { from: note.from, to: note.to, text, reason: note.via === "route" ? undefined : note.reason || undefined, switch: false }
  }
  if (note.kind === "failover") {
    const s = note.switch
    const why = t(`failover.why.${s.reason}` as MessageKey, { time: s.until ? formatTime(s.until) : "" })
    return { from: null, to: [], text: t("failover.switched", { from: modelName(s.fromModel), why, to: modelName(s.toModel) }), reason: undefined, switch: true }
  }
  return undefined
}

// The agent a kept memory belongs to (its scope "agent:<id>"), else none.
export const memoryAgent = (scope: string) => (scope.startsWith("agent:") ? scope.slice("agent:".length) : undefined)

// ---------- the box: @ and + (desktop phase 3 §2) ----------

// The mention the cursor is in: an @ after a space or at the start, and what's typed after it (no space yet).
export function mentionAt(text: string, cursor: number): { readonly start: number; readonly query: string } | undefined {
  const before = text.slice(0, cursor)
  const m = /(^|\s)@([\p{L}\p{N}_-]*)$/u.exec(before)
  if (!m) return undefined
  return { start: before.length - m[2]!.length - 1, query: m[2]! }
}

// The text with that mention replaced by "@handle " (the server reads mentions by handle), and where the cursor goes.
export function applyMention(text: string, at: { start: number; query: string }, agent: Pick<Agent, "name">): { readonly text: string; readonly cursor: number } {
  const handle = `@${skillHandle(agent.name)} `
  const end = at.start + 1 + at.query.length
  const next = text.slice(0, at.start) + handle + text.slice(end).replace(/^ /, "")
  return { text: next, cursor: at.start + handle.length }
}

// Who @ offers: the chat's agents first ("In this chat"), then the other teammates ("Call into the chat"), filtered by
// what's typed (name, handle or role).
export function mentionables(members: ReadonlyArray<Agent>, agents: ReadonlyArray<Agent>, query: string): { readonly agent: Agent; readonly member: boolean }[] {
  const q = query.toLowerCase()
  const fits = (a: Agent) => !q || a.name.toLowerCase().includes(q) || skillHandle(a.name).includes(q) || a.title.toLowerCase().includes(q)
  const others = agents.filter((a) => isTeammate(a) && !members.some((m) => m.id === a.id))
  return [...members.filter(fits).map((agent) => ({ agent, member: true })), ...others.filter(fits).map((agent) => ({ agent, member: false }))]
}

// The skills in a chat's reach (the person's, its project's, its agents'): kept, kind "skill" (desktop mentions::skills).
export function skillsFor(memories: ReadonlyArray<Memory>, chat: Pick<Chat, "projectId" | "agentIds">): Memory[] {
  const scopes = new Set(["user", ...(chat.projectId ? [`project:${chat.projectId}`] : []), ...chat.agentIds.map((a) => `agent:${a}`)])
  return memories.filter((m) => m.kind === "skill" && m.state === "active" && scopes.has(m.scope))
}

// "$handle" for a skill (its title), as the server reads skills in a message.
export const skillToken = (m: Pick<Memory, "title">) => `$${skillHandle(m.title)}`

// ---------- shared channels (spec 030) ----------

// The team's people as the phone knows them (GET /api/team); none on a local server.
type People = ReadonlyArray<Pick<TeamMember, "userId" | "name">>

export const personName = (people: People, id: string | null | undefined): string | undefined => (id ? people.find((p) => p.userId === id)?.name : undefined)

// Who may decide an approval: its requester; a routine's (no requester) goes to the channel's owners. Without a team
// (one computer) or a person, everything is mine.
export function mayDecide(a: Pick<Approval, "personId">, me: string | undefined, chat: Pick<Chat, "people"> | undefined): boolean {
  if (!me) return true
  if (a.personId) return a.personId === me
  const owners = (chat?.people ?? []).filter((p) => p.role === "owner")
  return owners.length === 0 || owners.some((p) => p.personId === me)
}

// "Waiting on Ana" for the approvals another person has to decide (the names, once each).
export function waitingOn(others: ReadonlyArray<Pick<Approval, "personId">>, people: People): string[] {
  return [...new Set(others.map((a) => personName(people, a.personId) ?? t("mobile.chat.someoneElse")))]
}

// The channel's members for its options page: its people (named when the team is known), then its agents.
export const memberNames = (chat: Pick<Chat, "people">, people: People, agentNames: ReadonlyArray<string>): string[] => [
  ...chat.people.flatMap((p) => personName(people, p.personId) ?? []),
  ...agentNames
]

// ---------- the turn trace (spec 035) ----------

// The replies of a round: the asker's (its turnId) and the teammates' that name it in roundOf. Alone: just this one.
// The replies of each round, indexed once: the asker's (its turnId) and the teammates' that name it in roundOf. A reply
// in no round is alone.
export function rounds(messages: ReadonlyArray<Message>): (m: Message) => ReadonlyArray<Message> {
  const by = new Map<string, Message[]>()
  for (const x of messages) {
    const key = x.role === "assistant" ? (x.roundOf ?? x.turnId) : null
    if (key) by.set(key, [...(by.get(key) ?? []), x])
  }
  return (m) => {
    const round = by.get(m.roundOf ?? m.turnId ?? "")
    return round && round.length > 1 ? round : [m]
  }
}

export type Chip = { readonly agents: number; readonly steps: number; readonly calls: number; readonly durationMs: number; readonly errors: number; readonly state: "done" | "failed" | "stopped" | "live" }
// What the chip under a reply sums up: its round's agents, work steps (no thought, reply or pass), span and failures.
export function chipOf(round: ReadonlyArray<Message>): Chip {
  const start = Math.min(...round.map((m) => m.at - (m.durationMs ?? 0)))
  const end = Math.max(...round.map((m) => m.at))
  const errors = round.reduce((n, m) => n + workSteps(m.steps).filter((s) => s.status === "error").length + (endingOf(m) === "failed" ? 1 : 0), 0)
  const stopped = round.some((m) => endingOf(m) === "cancelled" || endingOf(m) === "interrupted")
  return {
    agents: new Set(round.map((m) => m.agentId)).size,
    steps: round.reduce((n, m) => n + workSteps(m.steps).length, 0),
    calls: round.length,
    durationMs: end - start,
    errors,
    state: errors > 0 ? "failed" : stopped ? "stopped" : "done"
  }
}
export const liveChip = (steps: ReadonlyArray<WorkStep>): Chip => ({ agents: 1, steps: workSteps(steps).length, calls: 1, durationMs: 0, errors: 0, state: "live" })

// "3 agentes · 12 etapas", "Parado · 3 etapas", "1 chamada"; the tail is the time, the error part red.
export function chipLabel(c: Chip): { readonly label: string; readonly tail: string | undefined; readonly failed: string | undefined } {
  const work = c.steps ? t("mobile.chat.steps", { count: c.steps }) : t("mobile.trace.chipCalls", { count: c.calls })
  const parts = [c.state === "stopped" ? t("mobile.trace.stopped") : undefined, c.agents > 1 ? t("mobile.trace.agents", { count: c.agents }) : undefined, work]
  return {
    label: parts.filter(Boolean).join(" · "),
    tail: c.durationMs > 0 ? formatDuration(c.durationMs) : undefined,
    failed: c.errors ? t("mobile.trace.chipErrors", { count: c.errors }) : undefined
  }
}

// Why an agent is in the round, in words (the server says which case; the phone words it).
const WHY: { readonly [K in TraceWhy["kind"]]: (w: Extract<TraceWhy, { kind: K }>, agents: ReadonlyArray<Pick<Agent, "id" | "name">>) => string } = {
  you: () => t("mobile.trace.whyYou"),
  asked: (w, agents) => t("mobile.trace.whyAsked", { name: agentName(agents, w.agentId) }),
  router: (w) => t("mobile.trace.whyRouter", { note: w.note }),
  fallback: () => t("mobile.trace.whyLead")
}
export const whyText = (why: TraceWhy, agents: ReadonlyArray<Pick<Agent, "id" | "name">>): string => (WHY[why.kind] as (w: TraceWhy, a: typeof agents) => string)(why, agents)

// A row's line: the step's own words, or what its kind is called (model calls, the estimated turn, a switch, a pass).
const KIND_TITLE: Partial<Record<TraceRow["kind"], (r: TraceRow) => string>> = {
  model: () => t("mobile.trace.model"),
  estimated: () => t("mobile.trace.estimated"),
  pass: () => t("mobile.trace.pass"),
  switch: (r) => (r.switch ? `${modelName(r.switch.fromModel)} → ${modelName(r.switch.toModel)}` : ""),
  wait: (r) => t("mobile.trace.waiting", { title: r.title })
}
export const rowTitle = (r: TraceRow, _turn?: TraceTurn) => KIND_TITLE[r.kind]?.(r) ?? r.title
export const rowKey = (turn: Pick<TraceTurn, "id">, i: number) => `${turn.id}:${i}`

// Where a row's bar sits on the trace's axis, as fractions of the width (a sliver at least, so it shows).
export function barOf(row: Pick<TraceRow, "startedAt" | "endedAt">, from: number, to: number): { readonly left: number; readonly width: number } {
  const span = Math.max(1, to - from)
  const left = Math.min(1, Math.max(0, (row.startedAt - from) / span))
  return { left, width: Math.max(0.01, Math.min(1 - left, (row.endedAt - row.startedAt) / span)) }
}

// What a note of this session draws: a chain stop is a Continue card, the rest one line (or nothing).
export type NoteItem = { readonly kind: "stop"; readonly stop: Stop } | { readonly kind: "note"; readonly line: NoteLine }
export function noteItem(note: Note, agents: ReadonlyArray<Pick<Agent, "id" | "name">>, messages: ReadonlyArray<Pick<Message, "role" | "at">>): NoteItem | undefined {
  if (note.kind === "handoff" && note.via === "limit") return { kind: "stop", stop: stopOf(note, agents, messages) }
  const line = noteLine(note, agents)
  return line && { kind: "note", line }
}

// A chain stop (handoff via "limit"): why, who waits, the text Continuar sends and whether a person already went on.
const STOP: Record<ChainStop, MessageKey> = { repeat: "chat.stopRepeat", stall: "chat.stopStall", budget: "chat.stopBudget", same: "mobile.trace.stopSame", time: "mobile.trace.stopTime", mentions: "mobile.trace.stopMentions" }
export type Stop = { readonly text: string; readonly waiting: ReadonlyArray<string>; readonly send: string | undefined; readonly continuedAt: number | undefined }
export function stopOf(note: Extract<Note, { kind: "handoff" }>, agents: ReadonlyArray<Pick<Agent, "id" | "name">>, messages: ReadonlyArray<Pick<Message, "role" | "at">>): Stop {
  const waiting = note.to.map((id) => agentName(agents, id))
  const handles = note.to.flatMap((id) => {
    const a = agents.find((x) => x.id === id)
    return a ? [`@${skillHandle(a.name)}`] : []
  })
  return {
    text: note.stop ? t(STOP[note.stop], { to: names(waiting) }) : t("chat.chainStopped"),
    waiting,
    send: handles.length ? t("mobile.trace.continueText", { handles: handles.join(" ") }) : undefined,
    continuedAt: messages.find((m) => m.role === "user" && m.at > note.at)?.at
  }
}

// What changing the chat's model sends. The account goes only when it changes, because naming one is signed; one of another
// provider needs no clearing: the server uses the new provider's own.
export function modelPatch(chat: Pick<Chat, "model" | "accountId">, { model, accountId, pinned, effort }: ModelChoice) {
  const provider = (id: string) => id.split("/")[0]
  const same = accountId === chat.accountId || (accountId === null && provider(model) !== provider(chat.model))
  return { model, modelPinned: pinned, effort, ...(same ? {} : { accountId }) }
}

// ---------- agents an agent proposes ----------

// What an agent may use, as a card counts it: web search and the own browser (one each) and the connectors not off.
export const powersOf = (p: ProposedAgent["permissions"]): number => Number(p.web) + Number(p.browser) + Object.values(p.grants).filter((g) => g !== "none").length

// An agent needs a name and something that says how it works.
export const mayCreate = (d: Pick<ProposedAgent, "name" | "description" | "instructions">): boolean => d.name.trim() !== "" && (d.instructions.trim() !== "" || d.description.trim() !== "")

// What the person changed on a proposed agent, and nothing else (empty: the proposal stands). Blank instructions follow what it does.
export function overrideOf(draft: ProposedAgent, edit: ProposedAgent | undefined): AgentOverride {
  if (!edit) return {}
  const description = edit.description.trim()
  const made = { name: edit.name.trim(), title: edit.title.trim(), description, instructions: edit.instructions.trim() || description, model: edit.model, access: edit.access, permissions: edit.permissions }
  return Object.fromEntries(Object.entries(made).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(draft[key as keyof typeof made])))
}

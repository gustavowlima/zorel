// What the phone's screens show, as pure functions of the server's data (no business rules: the order of a list, who
// a line names, how a reply is laid out). Tested in view.test.ts.
import { type Agent, type Chat, isTeammate, type Memory, type Message, skillHandle, type Task, workSteps } from "@zorel/contracts"
import type { TeamMember } from "@zorel/contracts/routes"
import { type Approval, ErrorCode, type ChatStatus, type Phrase, type WorkStep } from "@zorel/contracts/events"
import { savedStep, summarize } from "@zorel/contracts/steps"
import type { Note } from "@zorel/contracts/chat-state"
import { formatTime, locale, type MessageKey, t } from "@zorel/i18n"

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
  const team = agents.filter((a) => isTeammate(a) && a.projectId === null)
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
  readonly files?: ReadonlyArray<string> | undefined // their names, for the bubble
}

export const unechoed = (outbox: ReadonlyArray<Outgoing>, messages: ReadonlyArray<Message>) =>
  outbox.filter((o) => o.state !== "sent" || !messages.some((m) => m.role === "user" && m.text === o.text && !o.seen.includes(m.id)))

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

// The folded line over a reply's work. Live: the step under way and how many so far. Done: what it adds up to (the
// web's summary), with the failures that still stand.
export type StepsLine =
  | { readonly kind: "working"; readonly title: string; readonly count: number }
  | { readonly kind: "done"; readonly parts: ReadonlyArray<{ kind: string; count: number }>; readonly failed: number; readonly count: number }

export function liveLine(steps: ReadonlyArray<WorkStep>): StepsLine | undefined {
  if (!steps.length) return undefined
  const current = [...steps].reverse().find((s) => s.status === "running" || s.status === "waiting") ?? steps[steps.length - 1]!
  return { kind: "working", title: current.title, count: steps.length }
}

export function savedLine(m: Pick<Message, "steps">): StepsLine | undefined {
  const work = workSteps(m.steps)
  if (!work.length) return undefined
  const { parts, failed } = summarize(work.map((s) => savedStep(s)))
  return { kind: "done", parts, failed, count: work.length }
}

// A saved step's line in the open list: its title, else what it ran or read.
export const savedTitle = (s: Message["steps"][number]) => s.title || s.detail || s.args

// ---------- Pendências ----------

// What waits on the person (the web's needsYou): every request and question, except the Agent creator's own proposals,
// which are decided in its conversation, on their card.
export const needsYou = (approvals: ReadonlyArray<Approval>, agents: ReadonlyArray<Pick<Agent, "id" | "builtin">>) =>
  approvals.filter((a) => !(a.tool === "zorel_create_agent" && agents.find((x) => x.id === a.agentId)?.builtin === "zorel"))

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
  const text = t(p.key as MessageKey, p.params)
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
    const text =
      note.via === "limit"
        ? t("chat.chainStopped")
        : note.via === "reply"
          ? t("chat.handedBack", { from: nameOf(note.from), to })
          : note.via === "route"
            ? note.reason
              ? t("chat.routedWhy", { to, reason: note.reason })
              : t("chat.routed", { to })
            : note.from
              ? t("chat.handoff", { from: nameOf(note.from), to })
              : t("mobile.chat.tookOver", { to })
    const reason = note.via === "route" || note.via === "limit" ? undefined : note.reason || undefined
    return { from: note.via === "limit" ? null : note.from, to: note.via === "limit" ? [] : note.to, text, reason, switch: false }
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

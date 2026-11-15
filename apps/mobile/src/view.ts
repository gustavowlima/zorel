// What the phone's screens show, as pure functions of the server's data (no business rules: the order of a list, who
// a line names, how a reply is laid out). Tested in view.test.ts.
import { type Agent, type Chat, isTeammate, type Message, skillHandle, workSteps } from "@zorel/contracts"
import { ErrorCode, type ChatStatus, type WorkStep } from "@zorel/contracts/events"
import { savedStep, summarize } from "@zorel/contracts/steps"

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
export type Outgoing = { readonly clientId: string; readonly text: string; readonly at: number; readonly state: "sending" | "sent" | "failed"; readonly seen: ReadonlyArray<string> }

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

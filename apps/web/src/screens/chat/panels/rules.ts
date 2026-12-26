// Pure rules of the channel parts, the team picker and the processes list, ported from crates/zorel-model
// (people.rs, worktrees.rs, crew.rs, processes.rs, search.rs) so they are tested without a screen.
import { projectCrew } from "../../../shell/crew"
import type { AgentRow, AgentTeamRow, ProcessList, Worktree } from "./types"

// ---------- people (spec 030) ----------
export type Role = "owner" | "member"
export interface Person {
  personId: string
  role: Role
}

/** Whether `me` owns the channel: a shared channel's owners, and anyone in a private one that is theirs. */
export function owns(chat: { visibility: "private" | "shared"; people: readonly Person[] }, me: string | undefined): boolean {
  if (me === undefined) return false
  if (chat.visibility !== "shared") return true
  return chat.people.some((person) => person.personId === me && person.role === "owner")
}

/** The people list after `person` is ticked (joins as a member) or unticked (an owner is never dropped by it). */
export function withMember(people: readonly Person[], person: string, on: boolean): Person[] {
  const at = people.findIndex((each) => each.personId === person)
  if (on && at < 0) return [...people, { personId: person, role: "member" }]
  if (!on && at >= 0 && people[at]?.role !== "owner") return people.filter((_, i) => i !== at)
  return [...people]
}

export const withRole = (people: readonly Person[], person: string, role: Role): Person[] =>
  people.map((each) => ({ personId: each.personId, role: each.personId === person ? role : each.role }))

// ---------- worktrees ----------
type WorktreeState = "stateConflict" | "stateWorking" | "stateReady" | "stateIdle"

/** How a worktree reads: a conflict first, then an agent at work in it, then work waiting to be joined. */
export function worktreeState(w: Pick<Worktree, "conflict" | "ahead" | "files">, working: boolean): WorktreeState {
  if (w.conflict) return "stateConflict"
  if (working) return "stateWorking"
  return w.ahead > 0 || w.files > 0 ? "stateReady" : "stateIdle"
}

/** Whether the worktree is an agent's own copy (it can be joined or discarded). */
export const isAgents = (w: Pick<Worktree, "agentId">) => w.agentId !== null

/** The branch a worktree is cut from, as its name reads in the panel. */
export const baseOf = (list: readonly Pick<Worktree, "base">[], gitBase: string | null | undefined) =>
  list.find((w) => w.base !== null)?.base ?? gitBase ?? "main"

/** The key the Changes picker gives the project folder (an agent's id is never empty). */
export const FOLDER = ""

/** Whether Changes keeps a turn: all of them, the folder's (an agent with no copy of its own), or one agent's. */
export function keepsTurn(only: string | null, agentId: string | null, copies: readonly string[]): boolean {
  if (only === null) return true
  if (only === FOLDER) return agentId === null || !copies.includes(agentId)
  return agentId === only
}

// ---------- crew (who answers in a chat) ----------
/** A chat holds 8 agents. */
export const CHAT_MEMBERS_MAX = 8

/** Agents that can be picked (spec 041): teammates only (not built-in, not archived); in a project, its crew; null: any. */
export const callable = (agents: readonly AgentRow[], crew: readonly string[] | null) =>
  agents.filter((a) => !a.builtin && a.archivedAt === null && (crew === null || crew.includes(a.id)))

/** Who a chat can take in: its project's crew, or any teammate in a channel (adding it there is what places it). */
export const crewOf = (ctx: { project: { id: string; agentIds: readonly string[] } | undefined; agents: readonly AgentRow[]; teams: readonly AgentTeamRow[] }) =>
  ctx.project ? projectCrew(ctx.project.id, ctx.project.agentIds, ctx.agents, ctx.teams) : null

export const teamsIn = (teams: readonly AgentTeamRow[], projectId: string | null) =>
  teams.filter((team) => team.projectId === null || team.projectId === projectId)

/** Letters without accents, lowercased. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** How a message names an agent or a team: its name folded, runs of other characters as "-". */
export const handleOf = (name: string) =>
  fold(name)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")

/** Whether `label` (or one of `keys`) holds the query, folded; an empty query holds everything. */
export const matches = (query: string, label: string, keys: readonly string[] = []) => {
  const q = fold(query.trim())
  return q === "" || [label, ...keys].some((text) => fold(text).includes(q))
}

interface TeamAdd {
  ids: string[]
  added: string[]
  overflow: number
}

/** The team's members in reach and not here yet join in its order, up to what a chat holds. */
export function withTeam(team: readonly string[], callableIds: readonly string[], members: readonly string[]): TeamAdd {
  const fresh = team.filter((id) => callableIds.includes(id) && !members.includes(id))
  const room = Math.max(0, CHAT_MEMBERS_MAX - members.length)
  const added = fresh.slice(0, room)
  return { ids: [...members, ...added], added, overflow: Math.max(0, fresh.length - room) }
}

/** The member list that makes `id` the lead: it first, the others in their order. */
export const withLead = (ids: readonly string[], id: string) => [id, ...ids.filter((each) => each !== id)]

// ---------- the lead's check (spec 058) ----------
export interface CheckTime {
  days: "weekdays" | "daily" | "hourly"
  time: string
}
const HOURLY = "0 9-18 * * 1-5"
export const cronOfCheck = ({ days, time }: CheckTime): string => {
  if (days === "hourly") return HOURLY
  const [hour, minute] = time.split(":").map(Number)
  return `${minute} ${hour} * * ${days === "weekdays" ? "1-5" : "*"}`
}
/** undefined: a pattern this dialog doesn't write (changed in Routines). */
export function checkOfCron(cron: string): CheckTime | undefined {
  if (cron === HOURLY) return { days: "hourly", time: "09:00" }
  const [, minute, hour, days] = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5)$/.exec(cron) ?? []
  if (minute === undefined || hour === undefined) return undefined
  return { days: days === "*" ? "daily" : "weekdays", time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}` }
}

// ---------- processes in a chat (parity 6.30) ----------
export type ProcessKind =
  | { kind: "server"; command: string; ports: readonly number[] }
  | { kind: "terminal"; label: string | null; n: number; busy: boolean }
  | { kind: "session"; agentId: string | null; provider: string }
type ProcessStop = { type: "server"; pid: number } | { type: "terminal"; chat: string; id: string } | { type: "session"; key: string }
export interface ChatProcess {
  what: ProcessKind
  cpu: number
  memory: number
  /** Runs inside another process (a server in a shell): listed, but left out of the totals. */
  nested: boolean
  stop: ProcessStop
}

/** The background processes of `chat`: its servers, shells and agent sessions; totals leave nested rows out. */
export function ofChat(list: ProcessList, chat: string): { rows: ChatProcess[]; cpu: number; memory: number } {
  const rows: ChatProcess[] = [
    ...list.servers
      .filter((s) => s.chatIds.includes(chat))
      .map((s) => ({ what: { kind: "server", command: s.command, ports: s.ports } as const, cpu: s.cpu, memory: s.memory, nested: s.nested, stop: { type: "server", pid: s.pid } as const })),
    ...list.terminals
      .filter((s) => s.chatId === chat)
      .map((s) => ({ what: { kind: "terminal", label: s.label, n: s.n, busy: s.busy } as const, cpu: s.cpu, memory: s.memory, nested: false, stop: { type: "terminal", chat: s.chatId, id: s.id } as const })),
    ...list.sessions
      .filter((s) => s.chatId === chat)
      .map((s) => ({ what: { kind: "session", agentId: s.agentId, provider: s.provider } as const, cpu: s.cpu, memory: s.memory, nested: false, stop: { type: "session", key: s.key } as const }))
  ]
  const own = rows.filter((row) => !row.nested)
  return { rows, cpu: own.reduce((sum, row) => sum + row.cpu, 0), memory: own.reduce((sum, row) => sum + row.memory, 0) }
}

// ---------- git ----------
/** The step that holds the primary button: the first one not done (commit, then push, then the pull request). */
export const firstStep = (hasFiles: boolean, canPush: boolean, prPending: boolean): "commit" | "push" | "pr" | "" =>
  hasFiles ? "commit" : canPush ? "push" : prPending ? "pr" : ""

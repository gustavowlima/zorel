// The agents' rules the screens decide with (port of crates/zorel-model/src/{agents,crew,agent_file}.rs and the draft of
// agent_page.rs): backup models and the terms of two subscriptions, the chat "Chat with" continues, what a saved version
// changed, a team's reach and members, which agents a skill reaches, what a grant amounts to, an agent's file, and the
// profile draft. Pure, so they are tested without a window.
import type { MessageKey } from "@zorel/i18n"
import type { Access, Agent, AgentPermissions, AgentTeam, Chat, Effort, FileSkill, Knowledge, MemoryMode, ModelInfo, ProviderAccount } from "./types.ts"

// ---------- who is a teammate ----------

/** A teammate: not Zorel's own (Zorel, the Installer) and not archived. */
export const isTeammate = (a: Pick<Agent, "builtin" | "archivedAt">) => !a.builtin && !a.archivedAt
export const isZorel = (a: Pick<Agent, "builtin">) => a.builtin === "zorel"

/** How a message names an agent or a team: its name without accents, lowercased, runs of other characters as "-". */
export function handleOf(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  return plain.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")
}

// ---------- backup models ----------

/** A backup model as the profile edits it: the model and the account it runs on (null: the provider's default). */
export interface Target {
  model: string
  accountId: string | null
}

/** The contract's cap on backup models (MAX_FAILOVER). */
export const MAX_BACKUPS = 8

/** The model a new backup starts on: the first ready model no target uses yet, else the primary again. Ready first. */
export function freshTarget(primary: string, list: readonly Target[], models: readonly ModelInfo[]): Target {
  const ready = models.filter((m) => !m.id.endsWith("…")).sort((a, b) => Number(!a.available) - Number(!b.available))
  const used = (id: string) => id === primary || list.some((t) => t.model === id)
  return { model: ready.find((m) => !used(m.id))?.id ?? primary, accountId: null }
}

const ACCOUNT_PROVIDER: Record<string, string> = { "claude-cli": "claude", "codex-cli": "codex" }

/** True while the chain mixes two subscription accounts of one provider and the terms aren't accepted yet: the warning
 *  shows, and Save waits for it. A target without an account counts as the provider's default one. */
export function termsPending(primary: Target, list: readonly Target[], accounts: readonly ProviderAccount[], accepted: boolean): boolean {
  if (accepted) return false
  const seen = new Map<string, Set<string>>()
  for (const target of [primary, ...list]) {
    const provider = ACCOUNT_PROVIDER[target.model.split("/")[0] ?? ""]
    if (!provider) continue
    const id = target.accountId ?? accounts.find((a) => a.provider === provider && a.isDefault)?.id ?? `${provider}-default`
    const ids = seen.get(provider) ?? new Set<string>()
    ids.add(id)
    seen.set(provider, ids)
  }
  return [...seen.values()].some((ids) => ids.size > 1)
}

/** Whether a backup model is charged by usage (an API model, not a subscription). */
export function isPerToken(model: string, models: readonly ModelInfo[]): boolean {
  const provider = model.split("/")[0] ?? ""
  return models.find((m) => m.provider === provider)?.kind === "api"
}

/** A model's name for a list: the provider's own name for it, else the part of the id after the provider. */
export const modelName = (id: string, models: readonly ModelInfo[]): string => models.find((m) => m.id === id)?.name ?? id.split("/").slice(1).join("/")

/** A list with one item moved to a new place (a drop, or Alt+arrow); the list as it was when it can't move. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items]
  const out = [...items]
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item as T)
  return out
}

/** The model the Builder starts on: Claude Code's Sonnet when it's there, else a Codex model, else the first
 *  subscription model ready, else any ready one. */
export function builderModel(models: readonly ModelInfo[]): string | undefined {
  const ready = models.filter((m) => m.available && !m.id.endsWith("…"))
  return (
    ready.find((m) => m.id === "claude-cli/sonnet") ??
    ready.find((m) => m.id.startsWith("codex-cli/")) ??
    ready.find((m) => m.kind === "subscription") ??
    ready[0]
  )?.id
}

// ---------- chats, versions ----------

/** The chat "Chat with" continues: the agent's latest chat where it is the only member, that is not a task (titled
 *  "Name: …") nor a routine's ("… (routine)"). Undefined: start a new one. */
export function directChat(chats: readonly Chat[], agent: Pick<Agent, "id" | "name">): Chat | undefined {
  const task = `${agent.name}: `
  return chats
    .filter((c) => c.agentIds.includes(agent.id))
    .sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
    .find((c) => c.agentIds.length === 1 && !c.title.startsWith(task) && !c.title.endsWith("(routine)"))
}

/** The profile fields a version keeps, in the order the history names them. */
export const VERSION_FIELDS = ["name", "title", "description", "instructions", "model", "accountId", "effort", "failover", "access", "permissions"] as const

/** The profile fields that differ between a version and the one before it, in the order given. */
export function changedFields<K extends string>(now: Record<string, unknown>, before: Record<string, unknown>, fields: readonly K[]): K[] {
  return fields.filter((f) => JSON.stringify(now[f]) !== JSON.stringify(before[f]))
}

// ---------- teams ----------

/** How many agents a team holds (the contract's TEAM_MAX). */
export const TEAM_MAX = 20

/** The agents a team can hold: teammates that are global or in the team's project. */
export const teamReach = (agents: readonly Agent[], teamProject: string | null): Agent[] =>
  agents.filter((a) => isTeammate(a) && (a.projectId === null || a.projectId === teamProject))

/** A member ticked or unticked: a new one joins at the end, so the order the person set stays. */
export function toggleMember(ids: readonly string[], id: string, on: boolean): string[] {
  const out = ids.filter((x) => x !== id)
  if (on) out.push(id)
  return out
}

/** A member moved one place up or down (undefined when it can't move that way). */
export function moveMember(ids: readonly string[], index: number, up: boolean): string[] | undefined {
  const to = up ? index - 1 : index + 1
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return undefined
  return moveItem(ids, index, to)
}

/** A team's agents, in its order, that are in reach (the members a team keeps when saved). */
export const teamMembers = (team: Pick<AgentTeam, "agentIds">, reach: readonly Agent[]): string[] => team.agentIds.filter((id) => reach.some((a) => a.id === id))

/** The teams an agent can belong to: a global agent any team, a project's agent that project's teams. */
export const teamsHere = (teams: readonly AgentTeam[], home: string | null): AgentTeam[] => teams.filter((t) => home === null || t.projectId === null || t.projectId === home)

// ---------- skills: who sees them ----------

/** The agents a skill reaches, as the list shows them: everyone, nobody left, or these agents' names. */
type UsedBy = { kind: "all" } | { kind: "none" } | { kind: "some"; names: string[] }

export function usedBy(ids: readonly string[], team: readonly Agent[]): UsedBy {
  if (ids.length === 0) return { kind: "all" }
  const names = team.filter((a) => isTeammate(a) && ids.includes(a.id)).map((a) => a.name)
  return names.length === 0 ? { kind: "none" } : { kind: "some", names }
}

/** The words for who a skill reaches ("All agents", "No agent", "Only X", "X +N"), as a catalog key and its values. */
export function usedByLabel(reach: UsedBy): { key: MessageKey; vars?: { name: string; count?: number } } {
  if (reach.kind !== "some") return { key: USED_BY_KEY[reach.kind] }
  const [name = "", ...rest] = reach.names
  return rest.length === 0 ? { key: "usedBy.only", vars: { name } } : { key: "usedBy.some", vars: { name, count: rest.length } }
}
const USED_BY_KEY = { all: "usedBy.all", none: "usedBy.none" } as const

/** The agents a skill names that are still teammates: what can be written back. */
const active = (ids: readonly string[], team: readonly Agent[]) => ids.filter((id) => team.some((a) => isTeammate(a) && a.id === id))

/** The most agents a skill can name (the contract's limit). */
const MAX_AGENTS = 50

/** The teammate that keeps a chat from learning: one that doesn't learn (memory "read") and shares a chat with this agent.
 *  A chat learns only when every agent in it does. */
export const notLearning = (agent: string, team: readonly Agent[], chats: readonly Chat[]): Agent | undefined =>
  team.filter(isTeammate).find((other) => other.id !== agent && other.memory === "read" && chats.some((c) => c.agentIds.includes(agent) && c.agentIds.includes(other.id)))

/** Whether an agent sees a skill: a skill that names no agent is everyone's. */
export const sees = (ids: readonly string[], agent: string) => ids.length === 0 || ids.includes(agent)

/** "Use it": the agent added to the teammates the skill already names. */
export function withAgent(ids: readonly string[], agent: string, team: readonly Agent[]): string[] {
  const out = active(ids, team)
  if (!out.includes(agent)) out.push(agent)
  return out
}

/** "Stop using" for one agent: the others written out. Undefined when nobody else would be left (an empty list would mean
 *  everyone) or the list would pass the limit: the person edits the skill instead. A skill that names no agent reaches the
 *  teammates its scope reaches (a project's: its own agents and the global ones). */
export function withoutAgent(ids: readonly string[], agent: string, team: readonly Agent[], scope: string | null): string[] | undefined {
  const project = scope?.startsWith("project:") ? scope.slice("project:".length) : null
  const rest = (ids.length === 0 ? team.filter((a) => isTeammate(a) && (project === null || a.projectId === null || a.projectId === project)).map((a) => a.id) : active(ids, team)).filter((id) => id !== agent)
  return rest.length > 0 && rest.length <= MAX_AGENTS ? rest : undefined
}

/** The picked agents that are no longer active (removed or archived): the engine refuses them, so they must be unticked. */
export const gone = (ids: readonly string[], team: readonly Agent[]) => ids.filter((id) => !team.some((a) => isTeammate(a) && a.id === id))

/** What a skill row's button does for this agent: put it in, take it out, or (when it is the only one using it) edit. */
export type SkillAct = { kind: "use"; agents: string[] } | { kind: "stop"; agents: string[] } | { kind: "edit" }

export function skillAct(agent: string, ids: readonly string[], team: readonly Agent[], scope: string | null): SkillAct {
  if (!sees(ids, agent)) return { kind: "use", agents: withAgent(ids, agent, team) }
  const rest = withoutAgent(ids, agent, team, scope)
  return rest ? { kind: "stop", agents: rest } : { kind: "edit" }
}

/** A skill's file on this computer, enabled in Zorel: the ones a page lists. */
export const enabledFiles = (files: readonly FileSkill[]) => files.filter((f) => f.enabled)

// ---------- permissions ----------

/** What the permissions amount to on a card: web search and the own browser (one each) and the connectors not off. */
export const powersCount = (p: AgentPermissions) => Number(p.web) + Number(p.browser) + Object.values(p.grants).filter((g) => g !== "none").length

/** How many powers the access meter counts: files and commands, the web, its browser, its own computer. */
export const POWERS = 4
export const accessGranted = (p: AgentPermissions) => 1 + Number(p.web) + Number(p.browser) + Number((p.computer ?? "none") !== "none")

const DEFAULT_PERMISSIONS: AgentPermissions = { web: true, browser: true, grants: {}, always: [] }

// ---------- an agent as a file ----------

const FILE_KIND = "zorel.agent"
const LEGACY_KIND = "zero.agent"

/** The file for an agent: the profile without the account, which belongs to this computer. */
export function exportAgentFile(agent: Pick<Agent, "name" | "title" | "description" | "instructions" | "model" | "effort" | "failover" | "access" | "memory" | "knowledge">) {
  return {
    kind: FILE_KIND,
    version: 1,
    name: agent.name,
    title: agent.title,
    description: agent.description,
    instructions: agent.instructions,
    model: agent.model,
    effort: agent.effort,
    failover: agent.failover.map((t) => ({ model: t.model, accountId: null })),
    access: agent.access,
    memory: agent.memory,
    knowledge: agent.knowledge
  }
}

type ImportRefusal = "not-an-agent" | "unreadable"
type ImportResult = { ok: true; payload: ImportedAgent } | { ok: false; refusal: ImportRefusal }
interface ImportedAgent {
  projectId: string | null
  name: string
  title: string
  description: string
  instructions: string
  model: string
  effort: Effort | null
  failover: Target[]
  access: Access
  memory: MemoryMode
  knowledge: Knowledge
}

const choice = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback)

/** The create payload for a file's text, in the project the import started from (null: every project). Text fields the file
 *  lacks are empty; a choice it doesn't hold takes the default. */
export function importAgentFile(text: string, projectId: string | null): ImportResult {
  let file: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    file = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return { ok: false, refusal: "unreadable" }
  }
  if (file.kind !== FILE_KIND && file.kind !== LEGACY_KIND) return { ok: false, refusal: "not-an-agent" }
  const str = (key: string) => (typeof file[key] === "string" ? (file[key] as string) : "")
  const failover = (Array.isArray(file.failover) ? file.failover : []).flatMap((t: unknown) => {
    const model = typeof t === "object" && t !== null ? (t as { model?: unknown }).model : undefined
    return typeof model === "string" ? [{ model, accountId: null }] : []
  })
  return {
    ok: true,
    payload: {
      projectId,
      name: str("name"),
      title: str("title"),
      description: str("description"),
      instructions: str("instructions"),
      model: str("model"),
      effort: (["low", "medium", "high", "max"] as const).find((e) => e === file.effort) ?? null,
      failover,
      access: choice(file.access, ["ask", "workspace", "full"], "workspace"),
      memory: choice(file.memory, ["auto", "ask", "read"], "ask"),
      knowledge: choice(file.knowledge, ["read", "none"], "read")
    }
  }
}

/** The file name's part of the agent's name: lower case, each run of other characters a dash, never a dash at an end. */
export const fileSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent"

// ---------- the profile draft ----------

export const NAME_MAX = 80
export const TITLE_MAX = 60
export const DESCRIPTION_MAX = 300
export const INSTRUCTIONS_MAX = 8000
/** The limits' steps: the monthly and the per-reply token caps the selects offer. */
export const MONTHLY = [1e6, 5e6, 20e6, 50e6, 100e6]
export const PER_REPLY = [1e5, 2.5e5, 5e5, 1e6, 2e6]

/** What the profile holds: what Save sends, and what "changed" compares. */
export interface Draft {
  name: string
  title: string
  description: string
  instructions: string
  model: string
  accountId: string | null
  effort: Effort | null
  backups: Target[]
  teams: string[]
  access: Access
  permissions: AgentPermissions
}

/** A new agent's blank profile, joining the team it was started from. */
export const blankDraft = (team: string | null): Draft => ({
  name: "",
  title: "",
  description: "",
  instructions: "",
  model: "claude-cli/sonnet",
  accountId: null,
  effort: null,
  backups: [],
  teams: team ? [team] : [],
  access: "workspace",
  permissions: DEFAULT_PERMISSIONS
})

/** An agent's saved profile, with the teams that hold it. */
export const savedDraft = (a: Agent, teams: string[]): Draft => ({
  name: a.name,
  title: a.title,
  description: a.description,
  instructions: a.instructions,
  model: a.model,
  accountId: a.accountId,
  effort: a.effort,
  backups: a.failover.map((f) => ({ model: f.model, accountId: f.accountId })),
  teams,
  access: a.access,
  permissions: a.permissions
})

/** The profile as the engine holds it, in a stable shape (untrimmed: an edit that differs is a change). */
const draftJson = (d: Draft): string => JSON.stringify({ ...d, teams: [...d.teams].sort() })

export const draftChanged = (now: Draft, saved: Draft) => draftJson(now) !== draftJson(saved)

/** The fields Save sends (trimmed where the engine trims them). Zorel takes only its model, account and effort. */
export function draftPayload(d: Draft, zorel: boolean) {
  if (zorel) return { model: d.model, accountId: d.accountId, effort: d.effort }
  return {
    name: d.name.trim(),
    title: d.title.trim(),
    description: d.description.trim(),
    instructions: d.instructions,
    model: d.model,
    accountId: d.accountId,
    effort: d.effort,
    failover: d.backups.map((t) => ({ model: t.model, accountId: t.accountId })),
    access: d.access,
    permissions: d.permissions
  }
}

/** The draft kept per place: an agent's, or a new agent's in its project (or every project). */
export const draftKey = (id: string | null, project: string | null) => (id ? `agent:${id}` : `new:${project ?? "global"}`)

/** Whether Save can run: a name, and no terms waiting. */
export const canSave = (d: Draft, busy: boolean, termsWaiting: boolean) => !busy && !termsWaiting && d.name.trim() !== ""

/** The limit select's values: no limit, the steps, and the current value when it is none of them. */
export const limitValues = (steps: readonly number[], current: number | null): Array<number | null> => [null, ...steps, ...(current !== null && !steps.includes(current) ? [current] : [])]

// ---------- the agents list ----------

/** Past this many agents the team gets a search field. */
export const SEARCH_AT = 8

export const matchesQuery = (a: Pick<Agent, "name" | "title" | "description">, query: string) =>
  query === "" || `${a.name} ${a.title} ${a.description}`.toLowerCase().includes(query.trim().toLowerCase())

interface AgentGroup {
  /** The project's id; null: the global group. */
  projectId: string | null
  agents: Agent[]
}

/** The teammates grouped as the list shows them: global first, then each project (in the projects' order), the empty ones
 *  left out; a search narrows the agents. */
export function groupAgents(agents: readonly Agent[], projects: ReadonlyArray<{ id: string }>, query: string): AgentGroup[] {
  const team = agents.filter((a) => isTeammate(a) && matchesQuery(a, query))
  return [null, ...projects.map((p) => p.id)].map((projectId) => ({ projectId, agents: team.filter((a) => a.projectId === projectId) })).filter((g) => g.agents.length > 0)
}

/** A hint as the tail of a title: no final full stop, the first letter lower case. */
export const lowered = (text: string) => {
  const t = text.replace(/\.+$/, "")
  return t.charAt(0).toLowerCase() + t.slice(1)
}

/** The line under an agent's name: what it is doing, else Zorel's description, its title, its description, its first line. */
export const rowLine = (a: Agent, statusLabel: string | undefined, zorelText: string): string =>
  (statusLabel && statusLabel !== "" ? statusLabel : undefined) ?? (isZorel(a) ? zorelText : undefined) ?? (a.title !== "" ? a.title : undefined) ?? (a.description !== "" ? a.description : undefined) ?? (a.instructions.split("\n")[0] ?? "")

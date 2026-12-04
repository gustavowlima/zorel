// A project page's pure rules (ported from zorel-model's crew.rs, labels.rs and the settings screen's connector rules).
import type { Agent, AgentTeam, ChatStatus } from "./types"

/** A project holds 8 agents it adds from the global list (the engine's ProjectPatch agentIds). */
export const PROJECT_AGENTS_MAX = 8
/** The team's faces before "+N more". */
export const TEAM_SHOWN = 8

const takesPart = (a: Agent) => !a.builtin && a.archivedAt === null

/** Only a global agent can be added to a project: not Zorel's own, not archived, not another project's. */
export const addable = (a: Agent): boolean => takesPart(a) && a.projectId === null

/**
 * A project's crew: the agents whose project it is, then the agents the project adds (its `agentIds`, in their order), then
 * the members of the teams whose project it is, once each. Built-in agents and archived ones never take part, and an added or
 * team member must be global or this project's. Not capped: a chat starts with at most 8.
 */
export function projectCrew(projectId: string, addedIds: readonly string[], agents: readonly Agent[], teams: readonly AgentTeam[]): string[] {
  const reachable = (id: string) => agents.some((a) => a.id === id && takesPart(a) && (a.projectId === null || a.projectId === projectId))
  const out = agents.filter((a) => takesPart(a) && a.projectId === projectId).map((a) => a.id)
  for (const id of addedIds) if (reachable(id) && !out.includes(id)) out.push(id)
  for (const team of teams.filter((t) => t.projectId === projectId)) for (const id of team.agentIds) if (reachable(id) && !out.includes(id)) out.push(id)
  return out
}

/** The project's agentIds with one more agent added, or null when it is there already or the list is full. */
export function withProjectAgent(current: readonly string[], id: string): string[] | null {
  if (current.includes(id) || current.length >= PROJECT_AGENTS_MAX) return null
  return [...current, id]
}

/** The project's agentIds without this agent. */
export const withoutProjectAgent = (current: readonly string[], id: string): string[] => current.filter((c) => c !== id)

/** The agents a project adds that still name a global agent: a deleted agent's id must not take a place (or make the PATCH 404). */
export const liveAddedIds = (addedIds: readonly string[], agents: readonly Agent[]): string[] => addedIds.filter((id) => agents.some((a) => a.id === id && addable(a)))

/** A chat's title: "New chat" for an empty one. */
export const untitled = (title: string): boolean => title === "" || title === "New chat" || title === "Novo chat"

/** "Ana is working" / "Ana and Rex are working" / "Ana waits for your OK" / "Ana asks you something" / "The last reply failed"; "" when idle. */
export function statusKey(status: ChatStatus): "status.running" | "status.runningMany" | "status.waiting" | "status.asking" | "status.failed" | null {
  switch (status.state) {
    case "running":
      return (status.agentIds?.length ?? 0) > 1 ? "status.runningMany" : "status.running"
    case "waiting":
      return status.label === "question" ? "status.asking" : "status.waiting"
    case "failed":
      return "status.failed"
    default:
      return null
  }
}

/** A project's chats by what they need from the person: those that wait or failed first, then those working, then the rest (newest first inside each). Empty groups are left out. */
export type ChatGroup = "needs" | "working" | "idle"
export function groupChats<C extends { id: string; createdAt: number }>(chats: readonly C[], statuses: Readonly<Record<string, ChatStatus>>): Array<{ group: ChatGroup; chats: C[] }> {
  const of = (c: C): ChatGroup => {
    const state = statuses[c.id]?.state
    return state === "waiting" || state === "failed" ? "needs" : state === "running" ? "working" : "idle"
  }
  const sorted = [...chats].sort((a, b) => b.createdAt - a.createdAt)
  return (["needs", "working", "idle"] as const).map((group) => ({ group, chats: sorted.filter((c) => of(c) === group) })).filter((g) => g.chats.length > 0)
}

/** The folder's refusal: the engine's reason for it (WorkspaceInvalid) as a catalog key, else null (its own message is used). */
export function folderRefusalKey(body: unknown): "workspace.invalid.relative" | "workspace.invalid.missing" | "workspace.invalid.not_directory" | "workspace.invalid.forbidden" | null {
  const reason = typeof body === "object" && body !== null ? (body as { reason?: unknown }).reason : undefined
  const keys = { relative: "workspace.invalid.relative", missing: "workspace.invalid.missing", not_directory: "workspace.invalid.not_directory", forbidden: "workspace.invalid.forbidden" } as const
  return typeof reason === "string" && reason in keys ? keys[reason as keyof typeof keys] : null
}

// ---------- custom connectors (the settings screen's rules, reused by a project's Tools tab) ----------

export const MODES = ["read", "approve", "auto"] as const
export type Mode = (typeof MODES)[number]

/** How a custom connector is reached: a command on this computer, or an address that asks for nothing, a key sent as a header, or a sign-in through the browser. */
export type Kind = "local" | "open" | "key" | "oauth"
export const isRemote = (kind: Kind): boolean => kind !== "local"

/** What the custom connector dialog collects. */
export interface ConnectorForm {
  kind: Kind
  name: string
  /** The command with its arguments (local) or the address (remote). */
  target: string
  /** NAME=value lines: the environment (local) or the headers (a remote with a key). */
  env: string
}

/** A connector's address in its row: its URL, or its command with its arguments. */
export const address = (s: { url: string; command: string; args: readonly string[] }): string => (s.url === "" ? [s.command, ...s.args].join(" ") : s.url)

/** The `NAME=value` lines as an object (a line without `=` or with an empty name is dropped). */
export function envLines(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const at = line.indexOf("=")
    if (at < 0) continue
    const name = line.slice(0, at).trim()
    if (name !== "") out[name] = line.slice(at + 1).trim()
  }
  return out
}

/** The body that creates a custom connector: a command (its first word, then its arguments) or an address, the environment or headers as NAME=value lines (a sign-in carries none), approve mode. `project` makes it one project's. */
export function connectorBody(form: ConnectorForm, project: string | null) {
  const env = form.kind === "local" || form.kind === "key" ? envLines(form.env) : {}
  const auth = form.kind === "oauth" ? ("oauth" as const) : ("none" as const)
  const base = { projectId: project, name: form.name.trim(), env, mode: "approve" as const, auth }
  if (isRemote(form.kind)) return { ...base, command: "", args: [] as string[], url: form.target.trim() }
  const [command = "", ...args] = form.target.split(/\s+/).filter(Boolean)
  return { ...base, command, args, url: "" }
}

/** What a copied MCP config says: the first server of `{ "mcpServers": { name: { ... } } }` (or of the bare `{ name: { ... } }`), a command with its args and env, or a URL with its headers. null when it isn't such JSON. */
export function parsePasted(text: string): ConnectorForm | null {
  let root: unknown
  try {
    root = JSON.parse(text.trim())
  } catch {
    return null
  }
  const rootObject = root as { mcpServers?: unknown }
  const servers = typeof root === "object" && root !== null ? (rootObject.mcpServers ?? root) : null
  if (typeof servers !== "object" || servers === null || Array.isArray(servers)) return null
  const first = Object.entries(servers as Record<string, unknown>)[0]
  if (!first || typeof first[1] !== "object" || first[1] === null) return null
  const [name, server] = first as [string, { url?: unknown; headers?: unknown; command?: unknown; args?: unknown; env?: unknown }]
  const lines = (v: unknown) => (typeof v === "object" && v !== null ? Object.entries(v).map(([k, val]) => `${k}=${typeof val === "string" ? val : ""}`).join("\n") : "")
  if (typeof server.url === "string") {
    const headers = lines(server.headers)
    return { kind: headers === "" ? "open" : "key", name, target: server.url, env: headers }
  }
  if (typeof server.command !== "string") return null
  const args = Array.isArray(server.args) ? server.args.filter((a): a is string => typeof a === "string").join(" ") : ""
  return { kind: "local", name, target: `${server.command} ${args}`.trim(), env: lines(server.env) }
}

/** A tool is hidden from the agents when its server is read-only and the tool writes or is sensitive. */
export const hiddenInReadMode = (readOnly: boolean, cls: "read" | "write" | "sensitive"): boolean => readOnly && cls !== "read"

/** A project's use over the last `days` days: replies, tokens and the cost the replies would have at API prices (null: no price known for any of them). */
export function usageOf(rows: ReadonlyArray<{ day: number; projectId: string | null; turns: number; inputTokens: number; outputTokens: number; cost: number | null }>, projectId: string, now: number, days = 30) {
  const since = now - days * 86_400_000
  const mine = rows.filter((r) => r.projectId === projectId && r.day >= since)
  const priced = mine.filter((r) => r.cost !== null)
  return {
    turns: mine.reduce((n, r) => n + r.turns, 0),
    tokens: mine.reduce((n, r) => n + r.inputTokens + r.outputTokens, 0),
    cost: priced.length === 0 ? null : priced.reduce((n, r) => n + (r.cost ?? 0), 0)
  }
}

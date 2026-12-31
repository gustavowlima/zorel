// Who a new chat starts with (the web's agent-options.ts, GPUI crew.rs): the agents that can be called here, a project's
// crew and the agent used last.
import type { Agent, Chat, Team } from "./types"

/** A chat holds 8 agents (NewChat/ChatPatch agentIds). */
export const CHAT_MEMBERS_MAX = 8

/**
 * Teammates only (not the hidden Installer), not archived, placed here (spec 041):
 * `crew` is the place's agents (a project's crew, a channel's members); null where picking IS adding (a new channel).
 */
export const callable = (agents: readonly Agent[], crew: readonly string[] | null): Agent[] =>
  agents.filter((a) => !a.builtin && a.archivedAt === null && (crew === null || crew.includes(a.id)))

/**
 * A project's crew (spec 041): the agents the project adds (in their order), then the members of the teams whose project
 * it is, once each; built-in and archived agents never take part. Not capped: a chat starts with at most CHAT_MEMBERS_MAX.
 */
export function projectCrew(projectId: string, added: readonly string[], agents: readonly Pick<Agent, "id" | "builtin" | "archivedAt">[], teams: readonly Pick<Team, "projectId" | "agentIds">[]): string[] {
  const takesPart = (id: string) => agents.some((a) => a.id === id && !a.builtin && a.archivedAt === null)
  const out: string[] = []
  for (const id of [...added, ...teams.filter((t) => t.projectId === projectId).flatMap((t) => t.agentIds)]) if (takesPart(id) && !out.includes(id)) out.push(id)
  return out
}

/** The agent used last: the first callable agent of the most recent chat that has one, else the first callable. */
export function lastUsed(chats: readonly Chat[], callableIds: readonly string[]): string | undefined {
  const recent = [...chats].sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
  return recent.flatMap((c) => c.agentIds).find((id) => callableIds.includes(id)) ?? callableIds[0]
}

/** Who answers a new chat when nobody was picked and no crew is set: the agent used last, outside a project only. */
export const defaultAnswer = (projectId: string | null, chats: readonly Chat[], callableIds: readonly string[]) =>
  projectId === null ? lastUsed(chats, callableIds) : undefined

/** The first callable agent's model, else the model of whoever leads: what a new chat is created with. */
export function modelFor(agents: readonly Agent[], ids: readonly string[]): string | undefined {
  return (agents.find((a) => a.id === ids[0]) ?? callable(agents, null)[0])?.model
}

/** Letters without accents, lowercased. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** How a message names an agent or a team: its name without accents, lowercased, runs of other characters as "-". */
export const handleOf = (name: string) => fold(name).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")

/** The "@handle"s a message names, in order, leaving out code in backticks (closed ones only, as the server reads it: memory/context.ts). */
export function mentions(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```|`[^`]*`/g, " ")
  return [...prose.matchAll(/(?<![\p{L}\p{N}_.-])@([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)].map((m) => m[1]!)
}

/** Who a message names that must join the chat first: callable agents (by handle) and teams' callable members, once each. */
export function toJoin(text: string, members: readonly string[], callableAgents: readonly Pick<Agent, "id" | "name">[], teams: readonly Pick<Team, "name" | "agentIds">[]): string[] {
  const out: string[] = []
  for (const handle of mentions(text)) {
    const key = fold(handle)
    const agent = callableAgents.find((a) => handleOf(a.name) === key)
    const named = agent ? [agent.id] : (teams.find((t) => handleOf(t.name) === key)?.agentIds ?? []).filter((id) => callableAgents.some((a) => a.id === id))
    for (const id of named) if (!members.includes(id) && !out.includes(id)) out.push(id)
  }
  return out
}

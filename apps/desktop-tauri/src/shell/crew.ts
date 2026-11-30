// Who a new chat starts with (the web's agent-options.ts, GPUI crew.rs): the agents that can be called here, a project's
// crew and the agent used last.
import type { Agent, Chat, Team } from "./types"

/** A chat holds 8 agents (NewChat/ChatPatch agentIds). */
export const CHAT_MEMBERS_MAX = 8

/** Teammates only (not Zorel, which is not selectable, nor the hidden Installer), not archived, global or this project's. */
export const callable = (agents: readonly Agent[], projectId: string | null): Agent[] =>
  agents.filter((a) => !a.builtin && a.archivedAt === null && (a.projectId === null || a.projectId === projectId))

/** Whether the agent is Zorel, the built-in teammate. */
export const isZorel = (agent: Agent | undefined) => agent?.builtin === "zorel"

/**
 * A project's crew: the agents whose project it is, the agents the project adds (in their order), then the members of
 * the teams whose project it is, once each. Not capped: a chat starts with at most CHAT_MEMBERS_MAX.
 */
export function projectCrew(projectId: string, added: readonly string[], agents: readonly Agent[], teams: readonly Team[]): string[] {
  const takesPart = (a: Agent) => !a.builtin && a.archivedAt === null
  const reachable = (id: string) => agents.some((a) => a.id === id && takesPart(a) && (a.projectId === null || a.projectId === projectId))
  const out = agents.filter((a) => takesPart(a) && a.projectId === projectId).map((a) => a.id)
  const members = [...added, ...teams.filter((t) => t.projectId === projectId).flatMap((t) => t.agentIds)]
  for (const id of members) if (reachable(id) && !out.includes(id)) out.push(id)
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
export function modelFor(agents: readonly Agent[], ids: readonly string[], projectId: string | null): string | undefined {
  return (agents.find((a) => a.id === ids[0]) ?? callable(agents, projectId)[0])?.model
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** How a message names an agent or a team: its name without accents, lowercased, runs of other characters as "-". */
export const handleOf = (name: string) => fold(name).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")

/** The "@handle"s a message names, in order, leaving out code in backticks. */
export function mentions(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?(```|$)|`[^`]*(`|$)/g, " ")
  return [...prose.matchAll(/(?<![\p{L}\p{N}_.-])@([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)].map((m) => m[1]!)
}

/** Who a message names that must join the chat first: callable agents (by handle) and teams' callable members, once each. */
export function toJoin(text: string, members: readonly string[], callableAgents: readonly Agent[], teams: readonly Team[]): string[] {
  const out: string[] = []
  for (const handle of mentions(text)) {
    const key = fold(handle)
    const agent = callableAgents.find((a) => handleOf(a.name) === key)
    const named = agent ? [agent.id] : (teams.find((t) => handleOf(t.name) === key)?.agentIds ?? []).filter((id) => callableAgents.some((a) => a.id === id))
    for (const id of named) if (!members.includes(id) && !out.includes(id)) out.push(id)
  }
  return out
}

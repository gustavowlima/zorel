// Who answers on Home (GPUI home/scope.rs): a project's crew, else the one agent picked (or the one used last).
import { callable, CHAT_MEMBERS_MAX, defaultAnswer, projectCrew, toJoin } from "../../shell/crew"
import type { Agent, Chat, Project, Team } from "../../shell/types"

interface Lists {
  agents: readonly Agent[]
  teams: readonly Team[]
  chats: readonly Chat[]
  projects: readonly Project[]
}

/** Who can be called from Home (spec 041): the project's crew; outside a project any teammate (the new channel takes it in). */
export function placeOf(lists: Lists, projectId: string | null): string[] | null {
  const project = lists.projects.find((p) => p.id === projectId)
  return project ? projectCrew(project.id, project.agentIds, lists.agents, lists.teams) : null
}

/** The project's crew (capped to what a chat holds); empty outside a project or when none is set. */
export function crewOf(lists: Lists, projectId: string | null): Agent[] {
  const project = lists.projects.find((p) => p.id === projectId)
  if (!project) return []
  return projectCrew(project.id, project.agentIds, lists.agents, lists.teams)
    .slice(0, CHAT_MEMBERS_MAX)
    .flatMap((id) => lists.agents.filter((a) => a.id === id))
}

/** The one agent that answers when there is no crew: the one picked, else the agent used last. */
export function singleOf(lists: Lists, projectId: string | null, chosen: string | null): Agent | undefined {
  const can = callable(lists.agents, placeOf(lists, projectId))
  const picked = can.find((a) => a.id === chosen)
  if (picked) return picked
  const id = defaultAnswer(projectId, lists.chats, can.map((a) => a.id))
  return lists.agents.find((a) => a.id === id)
}

export function membersOf(lists: Lists, projectId: string | null, chosen: string | null): Agent[] {
  const crew = crewOf(lists, projectId)
  return crew.length > 0 ? crew : [singleOf(lists, projectId, chosen)].filter((a): a is Agent => a !== undefined)
}

/** Who is in the chat a message starts: the scope's members, then whoever the message names (up to what a chat holds). */
export function joining(lists: Lists, projectId: string | null, chosen: string | null, text: string): { members: string[]; named: string[] } {
  const members = membersOf(lists, projectId, chosen).map((a) => a.id)
  const teams = lists.teams.filter((t) => t.projectId === null || t.projectId === projectId)
  const named = toJoin(text, members, callable(lists.agents, placeOf(lists, projectId)), teams).slice(0, Math.max(0, CHAT_MEMBERS_MAX - members.length))
  return { members, named }
}

/** Nobody to answer: the message cannot start a chat yet. */
export const nobody = (lists: Lists, projectId: string | null, chosen: string | null, text: string) => {
  const { members, named } = joining(lists, projectId, chosen, text)
  return members.length === 0 && named.length === 0
}

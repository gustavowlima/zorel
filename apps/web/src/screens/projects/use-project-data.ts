// What a project's page reads: the projects, agents, teams and chats (read again when the engine says one changed) and the
// state of every chat as it changes.
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import type { Agent, AgentTeam, Chat, ChatStatus, Project } from "./types"

export interface ProjectData {
  projects: Project[]
  agents: Agent[]
  teams: AgentTeam[]
  chats: Chat[]
}

export function useProjectData() {
  return useResource<ProjectData>(async () => {
    const [projects, agents, teams, chats] = await Promise.all([engine.projects.list(), engine.projects.agents(), engine.projects.teams(), engine.projects.chats()])
    return { projects: [...projects], agents: [...agents], teams: [...teams], chats: [...chats] }
  }, ["projects", "agents", "teams", "chats"])
}

/** The state of every chat, by id, as the engine reports it. */
export function useChatStatuses(): Record<string, ChatStatus> {
  const [statuses, setStatuses] = useState<Record<string, ChatStatus>>({})
  useEffect(() => engine.projects.statuses((status) => setStatuses((old) => ({ ...old, [status.chatId]: status }))), [])
  return statuses
}

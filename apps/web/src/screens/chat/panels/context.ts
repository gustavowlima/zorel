// What the tabs read about the chat: its row, project folder, team people and agents. Read again when the engine says the
// chats, projects or agents changed.
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import type { AgentRow, AgentTeamRow, ChatRow, ProjectRow } from "./types"

export interface ChatContext {
  chat: ChatRow | undefined
  project: ProjectRow | undefined
  /** The project's folder on this computer; null: no folder (Files, Git and Terminal are not offered). */
  folder: string | null
  agents: readonly AgentRow[]
  teams: readonly AgentTeamRow[]
  projects: readonly ProjectRow[]
  /** A team server: its people and who I am. undefined on this computer. */
  me: string | undefined
  people: ReadonlyArray<{ id: string; name: string }>
  team: boolean
}

export function useChatContext(chatId: string) {
  return useResource(async (): Promise<ChatContext> => {
    const [chat, projects, agents, teams, team] = await Promise.all([
      engine.panels.chat(chatId),
      engine.panels.projects(),
      engine.panels.agents(),
      engine.panels.agentTeams(),
      engine.panels.team()
    ])
    const project = projects.find((p) => p.id === chat?.projectId)
    return {
      chat,
      project,
      folder: project?.path ?? null,
      agents,
      teams,
      projects,
      me: team?.me.id,
      people: team?.members.map((m) => ({ id: m.userId, name: m.name })) ?? [],
      team: team !== undefined
    }
  }, ["chats", "projects", "agents", "teams"], `chat-context:${chatId}`)
}

/** Git in the chat's folder. The chat asks when it opens, so the panel finds the answer ready; only the open panel follows changes. */
export function useGitStatus(chatId: string, folder: string | null, lists: Parameters<typeof useResource>[1] = []) {
  // The key carries the folder: it arrives after the first read, and git is asked again then.
  return useResource(() => (folder ? engine.panels.gitStatus(chatId) : Promise.reject(new Error("no folder"))), lists, folder ? `git:${chatId}:${folder}` : undefined)
}

/** The project's files. The panel asks when it opens, so Files finds them ready and only reads again behind what it shows. */
export function useProjectFiles(chatId: string, projectId: string | null, lists: Parameters<typeof useResource>[1] = []) {
  return useResource(() => (projectId ? engine.panels.files(projectId, chatId) : Promise.resolve([])), lists, projectId ? `files:${projectId}:${chatId}` : undefined)
}

export const initials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letter = (word: string | undefined) => (word ? [...word][0]?.toUpperCase() ?? "" : "")
  if (words.length === 0) return ""
  if (words.length === 1) return [...(words[0] ?? "")].slice(0, 2).join("").toUpperCase()
  return letter(words[0]) + letter(words.at(-1))
}

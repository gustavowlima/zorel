// What a workspace's shell reads and changes (spec 036 phase 2, shell and inbox slice): the sidebar's chats, projects and
// statuses, the palette's search, Home's brief, new channels and projects.
// TODO(multi-engine): a place is an engine; listing, creating and switching them is the Rust shell's (phase 3). These
// calls act on the engine the page is bound to now.
import { AgentTeam, Chat, FolderListing, GitHubRepositories, ModelInfo, Preferences, Project, Routine, SearchHit, Today } from "@zorel/contracts"
import { ChatStatus } from "@zorel/contracts/events"
import { Schema } from "effect"
import { ownZone, type Client, type EngineError } from "../client"

interface NewChannel {
  projectId: string | null
  agentIds: readonly string[]
  model: string
  /** Shared channels on a team server: who else takes part. */
  people?: readonly string[]
}

interface NewProject {
  name: string
  brief: string
  /** A folder; null: the agents work in an empty Zorel folder. */
  path?: string | null
  /** A git repository the engine clones (into `path`, else a folder named after it). */
  repository?: string | null
}

interface NewChatRequest {
  projectId: string | null
  agentIds: readonly string[]
  model: string
  accountId?: string | null
  effort?: string | null
  modelPinned?: boolean
}

/** The words of an engine's refusal of a project (a folder it won't use, git's own message), else the error's own. */
export function refusalOf(error: unknown, say: (reason: string) => string): string {
  const body = (error as EngineError | undefined)?.body as { message?: unknown; reason?: unknown } | undefined
  if (typeof body?.reason === "string") return say(body.reason)
  if (typeof body?.message === "string") return body.message
  return error instanceof Error ? error.message : String(error)
}

export const workspacesApi = (client: Client) => ({
  /** An engine refusal in words (see `refusalOf`). */
  refusalOf,
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  projects: () => client.get("/api/projects", Schema.Array(Project)),
  teams: () => client.get("/api/teams", Schema.Array(AgentTeam)),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  routines: () => client.get("/api/routines", Schema.Array(Routine)),
  /** Every chat's status once, then each change: returns the stop function. */
  watchStatuses: (onStatus: (status: ChatStatus) => void, onError?: (error: EngineError) => void) =>
    client.stream("subscribeStatus", undefined, ChatStatus, onStatus, onError),
  /** The messages that hold `q` (two characters at least). */
  searchMessages: (q: string) => client.get(`/api/search?q=${encodeURIComponent(q)}`, Schema.Array(SearchHit)),
  renameChat: (id: string, title: string) => client.patch(`/api/chats/${id}`, { title }, Chat),
  setChatAgents: (id: string, agentIds: readonly string[]) => client.patch(`/api/chats/${id}`, { agentIds }, Chat),
  removeChat: (id: string) => client.remove(`/api/chats/${id}`),
  removeProject: (id: string) => client.remove(`/api/projects/${id}`),
  /** The order of one group: a project's chats, or the loose ones (`projectId` null). */
  reorderChats: (projectId: string | null, ids: readonly string[]) =>
    client.put("/api/chats/order", { projectId, ids }, Schema.Unknown).then(() => undefined),
  reorderProjects: (ids: readonly string[]) => client.put("/api/projects/order", { ids }, Schema.Unknown).then(() => undefined),
  /** The first message of a chat (text only: attachments and the model choice come with the chat's composer). */
  send: (chatId: string, text: string) =>
    client.rpc("send", { chatId, clientId: crypto.randomUUID(), text: text.trim() }, Schema.Unknown).then(() => undefined),
  /** Pauses every agent (running turns stop, new ones wait) or resumes them; `paused` is read from the preferences. */
  paused: () => client.get("/api/preferences", Preferences).then((p) => p.paused),
  setPaused: (paused: boolean) => client.put("/api/pause", { paused }, Schema.Unknown).then(() => undefined),
  createChat: (body: NewChatRequest) => client.post("/api/chats", body, Chat),
  /** A new channel, then its name; a name that did not stick is reported by `titled: false`, the channel exists. */
  createChannel: async (title: string, body: NewChannel) => {
    const chat = await client.post("/api/chats", body, Chat)
    if (title === "") return { chat, titled: true }
    const renamed = await client.patch(`/api/chats/${chat.id}`, { title }, Chat).then(
      (c) => c,
      (error: unknown) => {
        console.warn("the channel was created but its name was not saved", error)
        return undefined
      }
    )
    return { chat: renamed ?? chat, titled: renamed !== undefined }
  },
  createProject: (body: NewProject) => client.post("/api/projects", body, Project),
  /** The person's GitHub repositories, to start a project from; whether they must connect GitHub first. */
  repositories: () => client.get("/api/github/repositories", GitHubRepositories),
  /** The subfolders of one folder (the New project dialog's folder list); no `dir`: the home folder. */
  folders: (dir?: string) => client.get(`/api/folders${dir ? `?dir=${encodeURIComponent(dir)}` : ""}`, FolderListing),
  /** Home's brief: what came in since the last one. */
  today: () => client.get("/api/today", Today),
  markRunsRead: (runIds: readonly string[]) => client.post("/api/today/read", { runIds }, Schema.Unknown).then(() => undefined),
  /** The person is here (their day starts at their first activity). */
  activity: (language: "en" | "pt-BR") => client.post("/api/activity", { timeZone: ownZone(), language }, Schema.Unknown).then(() => undefined)
})

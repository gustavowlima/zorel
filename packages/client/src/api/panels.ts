// The engine's endpoints behind the chat's side panels (spec 036 phase 2): channel people and worktrees, files, git,
// processes, terminals' lists, turn diffs. The terminal and browser sockets are not here: the page cannot hold a
// WebSocket to the engine, so their frames travel over the shell's bridge (apps/web/src/screens/terminal).
import {
  AgentTeam,
  Agent,
  ChannelWorktree,
  Chat,
  FileDiff,
  FindResult,
  GitBranch,
  GitStatus,
  LocalServer,
  ProcessList,
  Project,
  WorkspaceFile
} from "@zorel/contracts"
import { SheetPreview } from "@zorel/contracts/files"
import { TeamView } from "@zorel/contracts/routes"
import { Schema } from "effect"
import { EngineError, type Client } from "../client"

const enc = encodeURIComponent
const chatPath = (chatId: string, rest = "") => `/api/chats/${enc(chatId)}${rest}`

// What the engine's contract keeps private (a shell's row, a script, a draft, a turn's diff) is read here by shape.
const TerminalSession = Schema.Struct({
  id: Schema.String,
  n: Schema.Number,
  label: Schema.NullOr(Schema.String),
  ended: Schema.Boolean,
  busy: Schema.Boolean
})
const ProjectScript = Schema.Struct({ name: Schema.String, command: Schema.String })
const GitDraft = Schema.Struct({ title: Schema.String, body: Schema.String })
const TurnDiff = Schema.Struct({ turnId: Schema.String, files: Schema.Array(FileDiff), revertedAt: Schema.NullOr(Schema.Number) })
const Sha = Schema.Struct({ sha: Schema.String })
const Url = Schema.Struct({ url: Schema.String })
const Trashed = Schema.Struct({ trashId: Schema.NullOr(Schema.String) })
const Saved = Schema.Struct({ size: Schema.Number })
const FileText = Schema.Struct({ contents: Schema.NullOr(Schema.String), size: Schema.Number })

type ChatPersonRole = "owner" | "member"
type FsOp =
  | { op: "create" | "open" | "reveal"; path: string }
  | { op: "rename"; path: string; to: string }
  | { op: "move"; paths: readonly string[]; to: string }
  | { op: "delete"; paths: readonly string[] }
  | { op: "restore"; id: string }

export interface FindOptions {
  text: string
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  include?: string
  exclude?: string
}

/** The query string of Find in files: flags are sent as `=1` only when on, globs only when not blank. */
export function findQuery(options: FindOptions): string {
  const query = [`text=${enc(options.text)}`]
  if (options.caseSensitive) query.push("caseSensitive=1")
  if (options.wholeWord) query.push("wholeWord=1")
  if (options.regex) query.push("regex=1")
  if (options.include?.trim()) query.push(`include=${enc(options.include)}`)
  if (options.exclude?.trim()) query.push(`exclude=${enc(options.exclude)}`)
  return query.join("&")
}

/** Why an action was refused: its reason in the person's language (`say`) when the engine names one, else git's or gh's own words, else undefined. */
export function refusalOf(error: unknown, say?: (reason: string) => string): string | undefined {
  const body = error instanceof EngineError ? error.body : undefined
  const reason = typeof body === "object" && body !== null ? (body as { reason?: unknown }).reason : undefined
  if (say && typeof reason === "string") return say(reason)
  const message = typeof body === "object" && body !== null ? (body as { message?: unknown }).message : undefined
  return typeof message === "string" && message !== "" ? message : undefined
}

export const panelsApi = (client: Client) => {
  let noTeam = false
  const send = (path: string, body: unknown = {}) => client.post(path, body, Schema.Unknown)
  return {
    refusalOf,

    // ---------- what the tabs depend on ----------
    /** The chat's own row (its project, agents, people, worktree), or undefined when it is gone. */
    chat: async (chatId: string) => (await client.get("/api/chats", Schema.Array(Chat))).find((chat) => chat.id === chatId),
    projects: () => client.get("/api/projects", Schema.Array(Project)),
    agents: () => client.get("/api/agents", Schema.Array(Agent)),
    agentTeams: () => client.get("/api/teams", Schema.Array(AgentTeam)),
    /** A team server's people and who the caller is; undefined on this computer (the route is the team server's). */
    team: async () => {
      if (noTeam) return undefined // asked once: the 404 of a local engine is not repeated into the console
      try {
        return await client.get("/api/team", TeamView)
      } catch (error) {
        if (error instanceof EngineError) {
          noTeam = true // a local engine has no team: not a failure to show
          return undefined
        }
        throw error
      }
    },
    /** A chat's agents: the new list in order (the first leads); `model` follows a new lead; `unpin` when it had none. */
    setTeam: (chatId: string, agentIds: readonly string[], options: { model?: string; unpin?: boolean } = {}) =>
      client.patch(
        chatPath(chatId),
        { agentIds, ...(options.model ? { model: options.model } : {}), ...(options.unpin ? { modelPinned: false } : {}) },
        Chat
      ),

    // ---------- channel: people and worktrees ----------
    /** The channel's whole list of people; the engine refuses anyone but an owner and keeps the creator an owner. */
    setPeople: (chatId: string, people: ReadonlyArray<{ personId: string; role: ChatPersonRole }>) =>
      client.put(chatPath(chatId, "/people"), { people }, Chat),
    worktrees: (chatId: string) => client.get(chatPath(chatId, "/worktrees"), Schema.Array(ChannelWorktree)),
    joinWorktree: (chatId: string, agentId: string) => send(chatPath(chatId, `/agents/${enc(agentId)}/worktree/merge`)),
    discardWorktree: (chatId: string, agentId: string) => client.remove(chatPath(chatId, `/agents/${enc(agentId)}/worktree`)),

    // ---------- git ----------
    gitStatus: (chatId: string) => client.get(chatPath(chatId, "/git"), GitStatus),
    /** What isn't committed yet, file by file. */
    gitDiff: (chatId: string) => client.get(chatPath(chatId, "/git/diff"), Schema.Array(FileDiff)),
    gitDraft: (chatId: string, kind: "commit" | "pr") => client.post(chatPath(chatId, "/git/draft"), { kind }, GitDraft),
    gitCommit: (chatId: string, message: string) => client.post(chatPath(chatId, "/git/commit"), { message }, Sha),
    gitPush: (chatId: string) => send(chatPath(chatId, "/git/push")),
    gitPr: (chatId: string, title: string, body: string) => client.post(chatPath(chatId, "/git/pr"), { title, body }, Url),
    gitBranch: (chatId: string, name: string) => send(chatPath(chatId, "/git/branch"), { name }),
    gitBranches: (chatId: string) => client.get(chatPath(chatId, "/git/branches"), Schema.Array(GitBranch)),
    /** The chat's own worktree on a new branch (the engine names it when `branch` is left out). */
    enterWorktree: (chatId: string, branch?: string) => send(chatPath(chatId, "/worktree"), branch ? { branch } : {}),
    leaveWorktree: (chatId: string) => client.remove(chatPath(chatId, "/worktree")),

    // ---------- changes (a turn's diff) ----------
    turnDiff: (turnId: string) => client.get(`/api/turns/${enc(turnId)}/diff`, TurnDiff),

    // ---------- files ----------
    files: (projectId: string, chatId: string) =>
      client.get(`/api/projects/${enc(projectId)}/files?chatId=${enc(chatId)}`, Schema.Array(WorkspaceFile)),
    /** contents null: binary, over 1 MB or unreadable. */
    readFile: (chatId: string, path: string) => client.get(chatPath(chatId, `/file?path=${enc(path)}`), FileText),
    /** The engine path of a file's own bytes (pictures, audio, video), for the shell's download. */
    rawPath: (chatId: string, path: string) => chatPath(chatId, `/file/raw?path=${enc(path)}`),
    /** A csv or xlsx parsed by the engine into rows of text, capped (rejects when the file is not a sheet). */
    sheet: (chatId: string, path: string) => client.get(chatPath(chatId, `/file/sheet?path=${enc(path)}`), SheetPreview),
    writeFile: (chatId: string, path: string, contents: string) => client.put(chatPath(chatId, "/file"), { path, contents }, Saved),
    /** create / rename / move / delete / restore / open / reveal; a delete answers the trash id that Undo restores. */
    fs: (chatId: string, op: FsOp) => client.post(chatPath(chatId, "/fs"), op, Trashed),
    find: (chatId: string, options: FindOptions) => client.get(chatPath(chatId, `/find?${findQuery(options)}`), FindResult),
    /** A path printed in a terminal: opened in the computer's default app. */
    openFile: (chatId: string, path: string) => send(chatPath(chatId, "/open"), { path }),

    // ---------- terminals' lists (their sockets are the shell's bridge) ----------
    terminals: (chatId: string) => client.get(chatPath(chatId, "/terminals"), Schema.Array(TerminalSession)),
    scripts: (chatId: string) => client.get(chatPath(chatId, "/scripts"), Schema.Array(ProjectScript)),
    servers: (chatId: string) => client.get(chatPath(chatId, "/servers"), Schema.Array(LocalServer)),
    closeTerminal: (chatId: string, session: string) => client.remove(chatPath(chatId, `/terminals/${enc(session)}`)),
    stopServer: (chatId: string, pid: number) => client.remove(chatPath(chatId, `/servers/${pid}`)),

    // ---------- processes ----------
    processes: () => client.get("/api/processes", ProcessList),
    stopServerProcess: (pid: number) => client.remove(`/api/processes/servers/${pid}`),
    closeSession: (key: string) => client.remove(`/api/processes/sessions/${enc(key)}`)
  }
}

// The shapes the panels read, taken from the typed calls in packages/client/src/api/panels.ts (never from the contracts:
// a component gets plain data).
import type { Engine } from "@zorel/client"

type Api = Engine["panels"]
type Answer<K extends keyof Api> = Api[K] extends (...args: never[]) => Promise<infer R> ? R : never
export type ChatRow = NonNullable<Answer<"chat">>
export type GitState = Answer<"gitStatus">
export type Worktree = Answer<"worktrees">[number]
export type TeamView = NonNullable<Answer<"team">>
export type AgentRow = Answer<"agents">[number]
export type AgentTeamRow = Answer<"agentTeams">[number]
export type ProjectRow = Answer<"projects">[number]
export type WorkspaceFile = Answer<"files">[number]
export type FindResult = Answer<"find">
export type FileDiff = Answer<"turnDiff">["files"][number]
export type ProcessList = Answer<"processes">
type ShellRow = Answer<"terminals">[number]
export type Script = Answer<"scripts">[number]
export type LocalServer = Answer<"servers">[number]

/** What the chat hands the panel: one reply that changed files (the Changes tab's rows). */
export interface ChangedTurn {
  turnId: string
  /** The agent that wrote the reply (null: the project folder's own turn / Zorel's). */
  agentId: string | null
  agentName: string
  at: number
  revertedAt: number | null
  changes: ReadonlyArray<{ path: string; status: "added" | "modified" | "deleted"; added: number; removed: number }>
}

export type FileStatus = "added" | "modified" | "deleted"

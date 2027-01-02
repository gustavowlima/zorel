import { Schema } from "effect"
import { BudgetPeriod } from "./budget"
import { FlowGraph, RoutineSchedule, Text } from "./flow"
import { Access, AgentColor, AgentPermissions, Cron, Effort, FailoverList, FileChange, Id, KnowledgeAccess, MemoryMode, ModelId, Name, RoutineDelivery, RoutineTell, RoutineWatch, Short, Switch, TaskCheck, TOKEN_LIMIT, TimeProfileInput, ToolMode, WorkStep } from "./entities"
import { AgentDescription, AgentTitle } from "./inputs"
import { LIMITS } from "./limits"

// ---------- workspace (ARCHITECTURE §9.1) ----------

// A folder Zorel refuses: missing, not a folder, relative, or a place agents must never own (disk root,
// home, Zorel's data folder).
export class WorkspaceInvalid extends Schema.Error<WorkspaceInvalid>("zorel/WorkspaceInvalid")(
  { _tag: Schema.tag("WorkspaceInvalid"), reason: Schema.Literals(["relative", "missing", "not_directory", "forbidden"]) },
  { httpApiStatus: 400 }
) {}

// Picking a project's folder (the New project dialog): the subfolders of one folder, absolute paths, and which of
// them are git repositories. `~` and nothing both mean the home folder.
export const MAX_FOLDERS = 500
export const Folder = Schema.Struct({ name: Schema.String, path: Schema.String, git: Schema.Boolean }).annotate({ identifier: "Folder" })
export type Folder = typeof Folder.Type
export const FolderListing = Schema.Struct({
  dir: Schema.String, // the folder listed, absolute and real
  home: Schema.String, // shown as ~
  parent: Schema.NullOr(Schema.String), // null at the top: the disk's, or on a team server an allowed root's
  folders: Schema.Array(Folder),
  roots: Schema.optionalKey(Schema.Array(Schema.String)) // a team server: the only folders it lists inside (ZOREL_FOLDER_ROOTS)
}).annotate({ identifier: "FolderListing" })
export type FolderListing = typeof FolderListing.Type

// The repositories a new project can start from. `git`: "own" on a person's computer (their git is signed in already, there
// is nothing to list), "connect" on a server until they connect GitHub, then "ready" with theirs, last pushed first.
export const GitHubRepositories = Schema.Struct({
  git: Schema.Literals(["own", "connect", "ready"]),
  repositories: Schema.Array(Schema.Struct({ name: Schema.String, url: Schema.String, private: Schema.Boolean }))
}).annotate({ identifier: "GitHubRepositories" })
export type GitHubRepositories = typeof GitHubRepositories.Type
// The repository a project's folder follows, as a web address (never what may be in its remote: a user, a password).
export const ProjectRepository = Schema.Struct({ url: Schema.NullOr(Schema.String) }).annotate({ identifier: "ProjectRepository" })

export const FileDiff = Schema.Struct({
  path: Schema.String,
  status: Schema.Literals(["added", "modified", "deleted"]),
  added: Schema.Number,
  removed: Schema.Number,
  patch: Schema.String // unified diff of this file (empty for binary files)
}).annotate({ identifier: "FileDiff" })
export type FileDiff = typeof FileDiff.Type
export const TurnDiff = Schema.Struct({ turnId: Id, files: Schema.Array(FileDiff), revertedAt: Schema.NullOr(Schema.Number) })

// Spec 035: what one answer did, and when it was part of a round of hand-offs, what the round did. Times in ms epoch.
// estimated: the engine couldn't tell its model requests apart; the row is the whole turn.
export const TraceCall = Schema.Struct({
  model: Schema.String,
  startedAt: Schema.Number,
  firstTokenAt: Schema.NullOr(Schema.Number),
  endedAt: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedTokens: Schema.Number,
  cost: Schema.NullOr(Schema.Number),
  estimated: Schema.Boolean
}).annotate({ identifier: "TraceCall" })
// One line of a trace, ready to draw (the server builds them; clients only lay them out). call/stepId: what the
// line's detail opens (a model call's numbers, or the step); switch rows carry the move.
export const TraceRowKind = Schema.Literals(["model", "estimated", "tool", "wait", "failed", "switch", "pass"])
export const TraceRow = Schema.Struct({
  kind: TraceRowKind,
  title: Schema.String, // a step's own words; "" on model, estimated and switch rows (the client names them by kind)
  startedAt: Schema.Number,
  endedAt: Schema.Number, // a running row ends at the trace's `at`
  slowest: Schema.Boolean, // the longest row of the whole trace
  call: Schema.NullOr(Schema.Struct({ seq: Schema.Number, of: Schema.Number, data: TraceCall })),
  stepId: Schema.NullOr(Id),
  switch: Schema.NullOr(Switch)
}).annotate({ identifier: "TraceRow" })
// Why a turn is in the trace: you called it, a teammate asked it (that turn's agent), the router picked it (its reason),
// or the router couldn't decide and the lead took it.
export const TraceWhy = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("you") }),
  Schema.Struct({ kind: Schema.Literal("asked"), agentId: Schema.NullOr(Id) }),
  Schema.Struct({ kind: Schema.Literal("router"), note: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("fallback") })
]).annotate({ identifier: "TraceWhy" })
export const TraceTurn = Schema.Struct({
  id: Id,
  agentId: Schema.NullOr(Id),
  state: Schema.Literals(["queued", "running", "completed", "failed", "interrupted"]),
  startedAt: Schema.NullOr(Schema.Number),
  endedAt: Schema.NullOr(Schema.Number),
  error: Schema.NullOr(Schema.String),
  askedBy: Schema.NullOr(Id), // the turn that handed this one work in its round; null: the round's asker, or no round
  routeNote: Schema.NullOr(Schema.String), // why the router picked this agent ("fallback: …" when it couldn't)
  switches: Schema.Array(Switch), // failover moves
  calls: Schema.Array(TraceCall),
  steps: Schema.Array(WorkStep),
  why: TraceWhy,
  goesOn: Schema.optionalKey(Schema.Boolean), // spec 066: a later turn of an agent already at work on the request (its team answered, it went on)
  rows: Schema.Array(TraceRow) // calls, steps and switches as lines, by start
}).annotate({ identifier: "TraceTurn" })
// Spec 066: one agent's part of a request: a task in its own chat, a part written down and not begun, or all an agent did
// where the others asked it by mention. What waits for the person is not here: the clients know it from the open approvals.
export const TracePart = Schema.Struct({
  id: Id,
  agentId: Schema.NullOr(Id),
  parentId: Schema.NullOr(Id), // the part that asked for it; null: the person did
  chatId: Id, // where it is done
  title: Schema.String, // "": nobody gave it a name (the agent the person wrote to)
  review: Schema.Boolean,
  state: Schema.Literals(["queued", "running", "done", "partial", "failed", "stopped"]), // running too while a part it asked for is
  turnIds: Schema.Array(Id), // its turns in `turns`, oldest first
  workedMs: Schema.Number, // the time somebody was on it or on what it asked for, each moment once
  cost: Schema.Number, // of its own turns, as the tokens: the parts add up to the trace's
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  checks: Schema.Array(TaskCheck), // what counts as done
  detail: Schema.NullOr(Schema.String), // what was asked, when it was written down
  result: Schema.NullOr(Schema.String), // its last words, once it ended (cut when very long)
  changes: Schema.Array(FileChange),
  artifacts: Schema.Array(Id), // what it made or changed in the library
  error: Schema.NullOr(Schema.String)
}).annotate({ identifier: "TracePart" })
export const Trace = Schema.Struct({
  turnId: Id, // the turn asked for
  at: Schema.Number, // when it was read: what still runs ends here
  from: Schema.Number, // the shared time axis, from the first start…
  to: Schema.Number, // …to the last end
  turns: Schema.Array(TraceTurn), // the whole team's turns on the request by start; else the round's, or the one turn
  parts: Schema.optionalKey(Schema.Array(TracePart)), // spec 066: who did what, the first one first; none when one agent did it all
  durationMs: Schema.Number,
  cost: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedTokens: Schema.Number,
  modelCalls: Schema.Number,
  toolCalls: Schema.Number,
  errors: Schema.Number
}).annotate({ identifier: "Trace" })
export type Trace = typeof Trace.Type
export type TraceTurn = typeof TraceTurn.Type
export type TracePart = typeof TracePart.Type
export type TraceRow = typeof TraceRow.Type
export type TraceRowKind = typeof TraceRowKind.Type
export type TraceWhy = typeof TraceWhy.Type
// Undo refused: these files changed after the turn (by you or a later turn).
export class UndoConflict extends Schema.Error<UndoConflict>("zorel/UndoConflict")(
  { _tag: Schema.tag("UndoConflict"), files: Schema.Array(Schema.String) },
  { httpApiStatus: 409 }
) {}
// Git in the chat's folder (apps/server/src/git/git.ts). files: the changed paths (porcelain), pr: the open pull
// request of the branch when the GitHub CLI finds one.
export const GitStatus = Schema.Struct({
  repo: Schema.Boolean,
  branch: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String), // the default branch pull requests go into (origin's HEAD, else main/master)
  upstream: Schema.NullOr(Schema.String),
  ahead: Schema.Number,
  behind: Schema.Number,
  files: Schema.Array(Schema.Struct({ path: Schema.String, status: Schema.Literals(["added", "modified", "deleted", "renamed"]) })),
  remote: Schema.Boolean,
  gh: Schema.Boolean,
  pr: Schema.NullOr(Schema.Struct({ number: Schema.Number, url: Schema.String, state: Schema.String, title: Schema.String })),
  commits: Schema.Array(Schema.Struct({ sha: Schema.String, subject: Schema.String, at: Schema.Number, pushed: Schema.Boolean })), // the latest on the branch
  conflicts: Schema.Array(Schema.String) // paths git lists as unmerged (a merge or rebase is waiting on them)
}).annotate({ identifier: "GitStatus" })
export type GitStatus = typeof GitStatus.Type

// A local branch; `current` is the one the chat's folder is on.
export const GitBranch = Schema.Struct({ name: Schema.String, current: Schema.Boolean }).annotate({ identifier: "GitBranch" })
export type GitBranch = typeof GitBranch.Type

// A file one commit changed: its path and what happened to it (a rename carries its new path).
export const GitCommitFile = Schema.Struct({ path: Schema.String, status: Schema.Literals(["added", "modified", "deleted", "renamed"]) }).annotate({ identifier: "GitCommitFile" })
export type GitCommitFile = typeof GitCommitFile.Type
// git or gh refused (its message, shown as is).
// What the chat's Run starts: a package.json script, or a command for any stack, in the project or a folder of it.
export const PreviewRequest = Schema.Struct({ script: Schema.optional(Text(100)), command: Schema.optional(Text(1000)), folder: Schema.optional(Text(500)) })
// Why it didn't come up (the problem, or the server's last output).
export class PreviewFailed extends Schema.Error<PreviewFailed>("zorel/PreviewFailed")({ _tag: Schema.tag("PreviewFailed"), message: Schema.String }, { httpApiStatus: 400 }) {}
// `reason`: GitHub refused, and what the person can do: connect it, put a new key, or let the key reach the repository.
export class GitFailed extends Schema.Error<GitFailed>("zorel/GitFailed")(
  { _tag: Schema.tag("GitFailed"), message: Schema.String, reason: Schema.optionalKey(Schema.Literals(["github_connect", "github_key", "github_access"])) },
  { httpApiStatus: 400 }
) {}
export const GitText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20_000))
export const GitDraft = Schema.Struct({ title: Schema.String, body: Schema.String })
export const WorkspaceFile = Schema.Struct({ path: Schema.String, status: Schema.NullOr(Schema.Literals(["added", "modified", "deleted"])) }).annotate({ identifier: "WorkspaceFile" })
export type WorkspaceFile = typeof WorkspaceFile.Type
export const MAX_WORKSPACE_FILES = 5000

// Find in files (the Files panel's Search): the folder's files the tree lists, searched line by line. Ranges and
// `offset` are UTF-8 bytes: `ranges` index `preview` (the line, trimmed around its first match), and `offset` is where
// the preview starts in the line, so a match's column is offset + start. Capped at MAX_FIND_MATCHES and
// MAX_FIND_FILES (`truncated` says the search stopped there).
export const MAX_FIND_MATCHES = 2000
export const MAX_FIND_FILES = 200
const FindFlag = Schema.optionalKey(Schema.Literals(["1"]))
const FindGlobs = Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1000))) // comma-separated, as an editor's
export const FindQuery = { text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)), caseSensitive: FindFlag, wholeWord: FindFlag, regex: FindFlag, include: FindGlobs, exclude: FindGlobs }
export const FindRange = Schema.Struct({ start: Schema.Int, end: Schema.Int }).annotate({ identifier: "FindRange" })
export const FindLine = Schema.Struct({ line: Schema.Int, offset: Schema.Int, preview: Schema.String, ranges: Schema.Array(FindRange) }).annotate({ identifier: "FindLine" })
export const FindFile = Schema.Struct({ path: Schema.String, lines: Schema.Array(FindLine) }).annotate({ identifier: "FindFile" })
export const FindResult = Schema.Struct({ files: Schema.Array(FindFile), matches: Schema.Int, truncated: Schema.Boolean }).annotate({ identifier: "FindResult" })
export type FindResult = typeof FindResult.Type

// ---------- workspace copy (spec 023) ----------

// What one workspace hands another (GET /api/workspace/bundle, POST it to the target): the checked items as a
// snapshot, with names in place of ids so the target can link them again. Never projects, chats, pages,
// attachments, provider accounts, usage or any secret (connector env values, tokens, OAuth state, webhook tokens).
// In a bundle every `serverId` (a routine's watch, delivery, flow steps) holds the connector's NAME, and an agent's
// `permissions.grants` are keyed by connector name; the import maps them to the target's connectors.
export const BUNDLE_ITEMS = ["agents", "skills", "connectors", "about", "settings", "routines"] as const
export const BundleItem = Schema.Literals(BUNDLE_ITEMS)
export type BundleItem = typeof BundleItem.Type
export const BundleAgent = Schema.Struct({
  name: Name, title: AgentTitle, description: AgentDescription, instructions: Text(8000), model: ModelId,
  accountId: Schema.NullOr(Id), // dropped on import when the target has no such account
  effort: Schema.NullOr(Effort), failover: FailoverList, access: Access, permissions: AgentPermissions,
  memory: MemoryMode, knowledge: KnowledgeAccess, tokenBudget: Schema.optionalKey(TOKEN_LIMIT), budgetPeriod: Schema.optionalKey(BudgetPeriod),
  // Bundles made before the budget had a period: their monthlyTokens is read as the budget over a month (the import).
  monthlyTokens: Schema.optionalKey(TOKEN_LIMIT), replyTokens: TOKEN_LIMIT,
  color: Schema.optionalKey(Schema.NullOr(AgentColor)), // absent in bundles made before agents had a colour
  teams: Schema.Array(Name).check(Schema.isMaxLength(50)) // global teams it belongs to, by name
}).annotate({ identifier: "BundleAgent" })
// owner: the agent whose own skill it is (by name); null: a skill for everyone. agents: who sees it (names; empty: all).
export const BundleSkill = Schema.Struct({ title: Text(80), text: Short(4000), owner: Schema.NullOr(Name), agents: Schema.Array(Name).check(Schema.isMaxLength(50)) }).annotate({ identifier: "BundleSkill" })
// Configuration only: envKeys are the variable names (the target asks for the values), never the values.
export const BundleConnector = Schema.Struct({
  name: Name, command: Text(500), args: Schema.Array(Text(500)).check(Schema.isMaxLength(30)), url: Text(500),
  envKeys: Schema.Array(Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_-]*$/), Schema.isMaxLength(200))).check(Schema.isMaxLength(50)),
  mode: ToolMode, auth: Schema.Literals(["none", "oauth"])
}).annotate({ identifier: "BundleConnector" })
// A fact about the person ("Sobre você"): the user's own scope only.
export const BundleFact = Schema.Struct({ text: Short(4000), essential: Schema.Boolean }).annotate({ identifier: "BundleFact" })
export const BundleSettings = Schema.Struct({
  memoryModel: Schema.Union([ModelId, Schema.Literal("")]),
  maxRunning: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxRunning.min, maximum: LIMITS.maxRunning.max })),
  maxPerChat: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxPerChat.min, maximum: LIMITS.maxPerChat.max })),
  // Optional: bundles made before these limits existed leave the target's own values alone.
  maxOpenTasks: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxOpenTasks.min, maximum: LIMITS.maxOpenTasks.max }))),
  maxAutomaticPerHour: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(LIMITS.maxAutomaticPerHour.min))),
  sessionMaxContext: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: LIMITS.sessionMaxContext.min, maximum: LIMITS.sessionMaxContext.max }))),
  failover: FailoverList, // global reserves; unknown accounts dropped on import
  timeProfile: TimeProfileInput
}).annotate({ identifier: "BundleSettings" })
// A routine's definition. agent: by name. webhook: whether it has one (the target makes a new address).
export const BundleRoutine = Schema.Struct({
  name: Name, agent: Name, prompt: Short(8000), cron: Schema.NullOr(Cron), schedule: Schema.NullOr(RoutineSchedule),
  webhook: Schema.Boolean, watch: Schema.NullOr(RoutineWatch), watchEvery: Schema.Literals([1, 5, 15, 60]),
  onDayStart: Schema.Boolean, lookFirst: Schema.Boolean, delivery: RoutineDelivery, tell: RoutineTell, urgent: Schema.Boolean,
  runIn: Schema.Literals(["own", "new"]), flow: Schema.NullOr(FlowGraph)
}).annotate({ identifier: "BundleRoutine" })
export type BundleRoutine = typeof BundleRoutine.Type
export const WorkspaceBundle = Schema.Struct({
  v: Schema.Literal(1),
  exportedAt: Schema.Number,
  items: Schema.Array(BundleItem).check(Schema.isMaxLength(BUNDLE_ITEMS.length)),
  agents: Schema.Array(BundleAgent).check(Schema.isMaxLength(200)),
  skills: Schema.Array(BundleSkill).check(Schema.isMaxLength(1000)),
  connectors: Schema.Array(BundleConnector).check(Schema.isMaxLength(100)),
  about: Schema.Array(BundleFact).check(Schema.isMaxLength(2000)),
  settings: Schema.NullOr(BundleSettings), // null: not copied
  routines: Schema.Array(BundleRoutine).check(Schema.isMaxLength(200))
}).annotate({ identifier: "WorkspaceBundle" })
export type WorkspaceBundle = typeof WorkspaceBundle.Type
// What an import created, and what it left out (name as in the bundle). exists: the same skill or fact is already
// there; agent_missing / connector_missing: what it uses is neither in the bundle nor here; invalid: the target refused it.
export const BundleSkip = Schema.Struct({ kind: BundleItem, name: Schema.String, reason: Schema.Literals(["exists", "agent_missing", "connector_missing", "invalid"]) }).annotate({ identifier: "BundleSkip" })
export type BundleSkip = typeof BundleSkip.Type
export const WorkspaceBundleSummary = Schema.Struct({
  agents: Schema.Number, skills: Schema.Number, connectors: Schema.Number, facts: Schema.Number, routines: Schema.Number,
  settings: Schema.Boolean, skipped: Schema.Array(BundleSkip)
}).annotate({ identifier: "WorkspaceBundleSummary" })
export type WorkspaceBundleSummary = typeof WorkspaceBundleSummary.Type

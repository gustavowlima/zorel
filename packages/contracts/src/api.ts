import { Schema, Struct } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { ArtifactFoldersGroup } from "./artifact-folders"
import { ArtifactsGroup } from "./artifacts"
import { FlowGraph, TriggerConfig } from "./flow"
import { AccountPatch, AdminsOnly, Agent, AgentRun, AgentVersion, AuditPage, AuditQuery, CatalogTool, ChannelWorktree, Chat, ChatNeedsAgentError, ChatOrder, DiaryEntry, CliIdSchema, CliInstallFailed, CliState, ComputerState, ComputerStatus, ConnectorDestination, ContextUsage, CronInvalid, DesktopInstallFailed, DesktopStatus, EngineCommand, FailoverList, FileSkill, FlowConflict, FlowInvalid, FsOp, Id, InstalledApp, KeyInfo, LastAgent, LocalServer, LoginStarted, McpServer, Memory, MemoryMap, MemoryVersion, Message, Millis, ModelId, ModelInfo, NewAccount, NewPage, NewRoutine, OpenFile, Page, PagePatch, PageVersion, ProcessList, Project, ProjectOrder, ProjectScript, ProviderAccount, RelPath, Routine, RoutineFlow, RoutineInvalid, RoutinePatch, RoutineQueueFull, RoutineRun, RoutineWeek, RunDetail, SearchHit, ServerVersion, UpdateWhen, Short, StepTest, StorageCleanup, StorageReport, TeamHandleTaken, TeamInvalid, TelegramStatus, TerminalSession, TimeProfileInput, Today, ToolInfo, TopTurn, TriggerTest, UsageRow, UsageSample, WorkStep } from "./entities"
import { AgentPatch, AgentTeam, AgentTeamPatch, ApprovalDecision, DraftAgentInput, DraftAgentOutput, DraftFailed, ImproveInstructionsInput, ImproveInstructionsOutput, ChatPatch, ChatPeoplePut, KeyInput, McpServerPatch, MemoryPatch, NewAgent, NewAgentTeam, NewChat, NewMcpServer, NewMemory, NewProject, Preferences, ProjectPatch } from "./inputs"
import { LIMITS } from "./limits"
import { ProgramsGroup } from "./programs"
import { VaultGroup } from "./vault"
import { WhatsAppGroup } from "./whatsapp"
import { MeetingsGroup } from "./meetings"
import { FileDiff, FindQuery, FindResult, FolderListing, GitHubRepositories, ProjectRepository, GitBranch, GitCommitFile, GitDraft, GitFailed, GitStatus, GitText, PreviewFailed, PreviewRequest, Trace, TurnDiff, UndoConflict, WorkspaceBundle, WorkspaceBundleSummary, WorkspaceFile, WorkspaceInvalid } from "./workspace"

// ---------- API ----------

const idParam = { id: Id }

// A task (spec 027): one piece of work one agent is given, with a start and an end. What is stored is open or closed and
// the last report's outcome; the live state (needs you, working, queued…) is derived by the clients from ChatStatus and
// the open approvals, so it never goes stale. `projectId` and `chatTitle` come from the origin chat.
export const TaskClosed = Schema.Literals(["done", "dropped"])
export const TaskOutcome = Schema.Literals(["done", "partial", "blocked"])
// Spec 058: one thing that must be true for the task to be done, and what shows that it is (null: not shown yet).
export const TaskCheck = Schema.Struct({ text: Schema.String, proof: Schema.NullOr(Schema.String) })
export type TaskCheck = typeof TaskCheck.Type
export const Task = Schema.Struct({
  id: Id,
  chatId: Id, // the chat the task came from
  taskChatId: Schema.NullOr(Id), // the hand-off's own chat; null for a task with no chat of its own
  agentId: Id, // the assignee
  byAgentId: Schema.NullOr(Id), // who handed it over; null: the person
  title: Schema.String.check(Schema.isMaxLength(200)),
  detail: Schema.optionalKey(Schema.NullOr(Schema.String)), // written by hand and kept for its start; once started, its chat's first message says it
  closed: Schema.NullOr(TaskClosed), // null: open
  outcome: Schema.NullOr(TaskOutcome), // the last report's "Status:" line
  kind: Schema.optionalKey(Schema.Literals(["work", "review"])), // spec 053
  verdict: Schema.optionalKey(Schema.NullOr(Schema.Literals(["approved", "changes_requested", "blocked"]))), // a review's verdict
  round: Schema.optionalKey(Schema.Number),
  checks: Schema.optionalKey(Schema.Array(TaskCheck)), // what counts as done
  requestId: Schema.optionalKey(Schema.NullOr(Id)), // the person's message it came from (spec 062); null: a routine's, or from before
  projectId: Schema.NullOr(Id),
  chatTitle: Schema.String,
  createdAt: Millis,
  updatedAt: Millis,
  closedAt: Schema.NullOr(Millis)
}).annotate({ identifier: "Task" })
export type Task = typeof Task.Type
export const TasksQuery = {
  open: Schema.optionalKey(Schema.Literals(["1", "0"])), // "1": open tasks; "0": closed ones, newest first
  project: Schema.optionalKey(Id),
  chat: Schema.optionalKey(Id),
  before: Schema.optionalKey(Schema.NumberFromString), // closed ones only: closed before this time (paging)
  limit: Schema.optionalKey(Schema.NumberFromString.check(Schema.isBetween({ minimum: 1, maximum: 200 })))
}
// A chat's history, all of it, or one page: the `limit` messages before `before` (a time), since the chat's summary.
export const MessagesQuery = {
  before: Schema.optionalKey(Schema.NumberFromString),
  limit: Schema.optionalKey(Schema.NumberFromString.check(Schema.isBetween({ minimum: 1, maximum: 200 })))
}
// What an agent waits for (spec 063): it ended its reply and goes on when this ends. A command it left running, or a time
// (`until`; `command` is empty, "ended" is that the time came). cut: Zorel closed under a command.
export const Wait = Schema.Struct({
  id: Id,
  chatId: Id,
  agentId: Schema.NullOr(Id),
  command: Schema.String,
  why: Schema.String, // the agent's few words
  until: Schema.optionalKey(Schema.NullOr(Millis)), // the time it waits for; none: it waits for the command (servers before 0.8.12 never send it)
  state: Schema.Literals(["running", "ended", "stopped", "limit", "cut"]),
  exitCode: Schema.NullOr(Schema.Number), // null with "ended": a command that could not run, or a time
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis)
}).annotate({ identifier: "Wait" })
export type Wait = typeof Wait.Type
// What it printed, the last part of it. `text` null: nothing came since the size the reader already has.
export const WaitOutput = Schema.Struct({
  size: Schema.Number,
  text: Schema.NullOr(Schema.String),
  cut: Schema.Boolean, // the start is not in `text`
  kept: Schema.Boolean // false: its days are over
}).annotate({ identifier: "WaitOutput" })
export type WaitOutput = typeof WaitOutput.Type
export const TaskPatch = Schema.Struct({ closed: Schema.NullOr(TaskClosed) }) // null: reopen
// Spec 030: a task the person writes by hand, the same path as a hand-off with the person as its author. Where it comes
// from: a chat they see (chatId) or a project (projectId: a new private channel there), exactly one. start: false
// keeps it planned ("Na fila"), with no chat of its own until POST /api/tasks/:id/start.
export const NewTask = Schema.Struct({
  title: Short(200),
  detail: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(8000))), // the text the agent gets; the title when absent
  agentId: Id,
  chatId: Schema.optionalKey(Id),
  projectId: Schema.optionalKey(Id),
  start: Schema.Boolean
})
  .check(Schema.makeFilter((t: { readonly chatId?: string; readonly projectId?: string }) => (t.chatId === undefined) !== (t.projectId === undefined), { title: "a chat or a project, exactly one" }))
  .annotate({ identifier: "NewTask" })
export type NewTask = typeof NewTask.Type

// Spec 030 (D11) + 033: a suggestion a detector made from the person's own data (signals). Only its owner sees it;
// Iniciar makes it a task. kind: the detector ("meeting_soon", "meeting_ended"); expiresAt: it leaves the list then.
export const Suggestion = Schema.Struct({
  id: Id,
  connector: Schema.String,
  kind: Schema.optionalKey(Schema.String),
  expiresAt: Schema.optionalKey(Schema.NullOr(Millis)),
  title: Schema.String,
  detail: Schema.String,
  state: Schema.Literals(["open", "started", "hidden"]),
  taskId: Schema.NullOr(Id),
  createdAt: Millis
}).annotate({ identifier: "Suggestion" })
export type Suggestion = typeof Suggestion.Type
// Iniciar: the agent that takes it, in a new private channel (optionally in a project).
export const SuggestionStart = Schema.Struct({ agentId: Id, projectId: Schema.optionalKey(Schema.NullOr(Id)) }).annotate({ identifier: "SuggestionStart" })
export const SuggestionsSetting = Schema.Struct({ enabled: Schema.NullOr(Schema.Boolean) }).annotate({ identifier: "SuggestionsSetting" })

// Spec 031: the person's own agenda. Meetings come from their calendar connector (their sign-in only); routines are the
// next runs of the routines they see.
export const AgendaPerson = Schema.Struct({ email: Schema.String, name: Schema.optionalKey(Schema.String), answer: Schema.optionalKey(Schema.String) })
export const AgendaItem = Schema.Struct({
  id: Id,
  kind: Schema.Literals(["meeting", "routine", "googleTask"]),
  title: Schema.String,
  start: Millis,
  end: Millis,
  link: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  meetPending: Schema.optionalKey(Schema.Boolean),
  recurring: Schema.optionalKey(Schema.Boolean),
  people: Schema.optionalKey(Schema.Array(AgendaPerson)),
  routineId: Schema.optionalKey(Id),
  dateRange: Schema.optionalKey(Schema.Struct({ start: Schema.String, end: Schema.String })),
  calendarName: Schema.optionalKey(Schema.String),
  /** A secondary calendar's key (the agenda's calendar picker); absent on the account's own calendar. */
  calendarKey: Schema.optionalKey(Schema.String),
  readOnly: Schema.optionalKey(Schema.Boolean)
}).annotate({ identifier: "AgendaItem" })
export type AgendaItem = typeof AgendaItem.Type
// account null: no calendar connector signed in. error: the connector failed (routines still listed).
export const Agenda = Schema.Struct({
  account: Schema.NullOr(Schema.Struct({ connector: Schema.String, email: Schema.NullOr(Schema.String), error: Schema.optionalKey(Schema.String), primaryOnly: Schema.optionalKey(Schema.Boolean), secondaryFailed: Schema.optionalKey(Schema.Boolean), calendars: Schema.optionalKey(Schema.Array(Schema.Struct({ key: Schema.String, name: Schema.String }))), tasks: Schema.optionalKey(Schema.Literals(["ready", "permission", "failed"])), tasksFailure: Schema.optionalKey(Schema.Literal("api_disabled")) })),
  items: Schema.Array(AgendaItem)
}).annotate({ identifier: "Agenda" })
export type Agenda = typeof Agenda.Type
const MeetingText = Schema.String.check(Schema.isMaxLength(2000))
const meetingFields = {
  title: MeetingText.check(Schema.isMinLength(1)),
  start: Millis,
  end: Millis,
  people: Schema.Array(Schema.String.check(Schema.isMaxLength(320))).check(Schema.isMaxLength(100)),
  link: MeetingText,
  location: MeetingText,
  description: Schema.String.check(Schema.isMaxLength(8192))
}
const endsAfterStart = Schema.makeFilter((m: { readonly start?: number; readonly end?: number }) => m.start === undefined || m.end === undefined || m.end > m.start, { title: "end after start" })
const CalendarDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/), Schema.makeFilter((day) => {
  const ms = Date.parse(day)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day
}))
export const MeetingFrequency = Schema.Literals(["daily", "weekly", "monthly", "yearly"])
const RecurrenceEnd = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("count"), count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })) }),
  Schema.Struct({ kind: Schema.Literal("date"), date: CalendarDate }),
  Schema.Struct({ kind: Schema.Literal("time"), at: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 253402300799000 })) })
])
const RecurrenceRule = Schema.Struct({
  frequency: MeetingFrequency,
  interval: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 999 })),
  weekdays: Schema.optionalKey(Schema.Array(Schema.Literals(["MO", "TU", "WE", "TH", "FR", "SA", "SU"])).check(Schema.isMinLength(1), Schema.isMaxLength(7))),
  ordinal: Schema.optionalKey(Schema.Literals([1, 2, 3, 4, 5])),
  end: Schema.optionalKey(RecurrenceEnd)
}).check(Schema.makeFilter(({ frequency, weekdays, ordinal }) => {
  if (ordinal !== undefined) return frequency === "monthly" && weekdays?.length === 1
  return weekdays === undefined || frequency === "weekly"
}))
export const NewMeeting = Schema.Struct({
  ...meetingFields,
  repeat: Schema.optionalKey(Schema.Union([MeetingFrequency, RecurrenceRule])),
  dateRange: Schema.optionalKey(Schema.Struct({ start: CalendarDate, end: CalendarDate }).check(Schema.makeFilter(({ start, end }) => start < end))),
  timeZone: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100), Schema.makeFilter((name) => {
    try { new Intl.DateTimeFormat("en", { timeZone: name }); return true } catch { return false }
  }))),
  generateMeet: Schema.optionalKey(Schema.Boolean),
  people: Schema.optionalKey(meetingFields.people),
  link: Schema.optionalKey(meetingFields.link),
  location: Schema.optionalKey(meetingFields.location),
  description: Schema.optionalKey(meetingFields.description)
})
  .check(endsAfterStart, Schema.makeFilter(({ repeat, dateRange, start }) => {
    if (typeof repeat !== "object" || !repeat.end) return true
    if (repeat.end.kind === "count") return true
    if (repeat.end.kind === "date") return dateRange !== undefined && repeat.end.date >= dateRange.start
    return dateRange === undefined && repeat.end.at >= start
  }, { title: "recurrence ends on or after the first event" }))
  .annotate({ identifier: "NewMeeting" })
export type NewMeeting = typeof NewMeeting.Type
export const StartMeetingNow = Schema.Struct({
  title: meetingFields.title,
  requestId: Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/))
}).annotate({ identifier: "StartMeetingNow" })
export const MeetingConference = Schema.Struct({
  item: AgendaItem,
  status: Schema.Literals(["pending", "ready", "failed"])
}).annotate({ identifier: "MeetingConference" })
// Any of NewMeeting's fields; when both times come, the end is still after the start.
export const MeetingPatch = Schema.Struct(Struct.map(meetingFields, Schema.optionalKey)).check(endsAfterStart).annotate({ identifier: "MeetingPatch" })
export type MeetingPatch = typeof MeetingPatch.Type
// The agenda's window: after its start, at most 31 days.
export const AgendaQuery = Schema.Struct({ from: Schema.NumberFromString, to: Schema.NumberFromString })
  .check(Schema.makeFilter(({ from, to }) => to > from && to - from <= 31 * 24 * 60 * 60_000, { title: "a window of at most 31 days" }))
  .annotate({ identifier: "AgendaQuery" })
// Spec 032: the caller's Google Calendar sign-in; email null when Google sent none. configured: this Zorel has a client id.
export const GoogleClientInfo = Schema.Struct({ configured: Schema.Boolean, clientId: Schema.NullOr(Schema.String), redirectUri: Schema.String, fromEnv: Schema.Boolean, cloud: Schema.Boolean, team: Schema.Boolean, canEdit: Schema.Boolean }).annotate({ identifier: "GoogleClientInfo" })
const ClientText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500))
export const GoogleClientInput = Schema.Struct({ clientId: ClientText, clientSecret: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))) }).annotate({ identifier: "GoogleClientInput" })
export const GoogleConnect = Schema.Struct({ authorizeUrl: Schema.String, limited: Schema.optionalKey(Schema.Boolean) }).annotate({ identifier: "GoogleConnect" })
export const GoogleAccount = Schema.Struct({ configured: Schema.Boolean, connected: Schema.Boolean, email: Schema.NullOr(Schema.String), connectionId: Schema.optionalKey(Schema.String) }).annotate({ identifier: "GoogleAccount" })
// The calendar refused or failed the write; the message is what it said.
export class AccountLoginFailed extends Schema.Error<AccountLoginFailed>("zorel/AccountLoginFailed")({
  _tag: Schema.tag("AccountLoginFailed"),
  reason: Schema.Literals(["busy", "cli_unavailable"])
}, { httpApiStatus: 409 }) {}
export class AgendaFailed extends Schema.Error<AgendaFailed>("zorel/AgendaFailed")({ _tag: Schema.tag("AgendaFailed"), message: Schema.String }, { httpApiStatus: 400 }) {}

export const Api = HttpApi.make("zorel")
  .add(ArtifactsGroup) // spec 044
  .add(ArtifactFoldersGroup) // spec 044, folders
  .add(
    HttpApiGroup.make("projects")
      .add(HttpApiEndpoint.get("list", "/api/projects", { success: Schema.Array(Project) }))
      .add(HttpApiEndpoint.post("create", "/api/projects", { payload: NewProject, success: Project, error: [WorkspaceInvalid, GitFailed] }))
      .add(HttpApiEndpoint.get("folders", "/api/folders", { query: { dir: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1024))) }, success: FolderListing, error: WorkspaceInvalid }))
      .add(HttpApiEndpoint.get("repositories", "/api/github/repositories", { success: GitHubRepositories, error: GitFailed }))
      .add(HttpApiEndpoint.get("repository", "/api/projects/:id/repository", { params: idParam, success: ProjectRepository, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.patch("update", "/api/projects/:id", { params: idParam, payload: ProjectPatch, success: Project, error: [HttpApiError.NotFound, WorkspaceInvalid] }))
      // Files of the workspace (up to MAX_WORKSPACE_FILES), marked with what changed since the project's first checkpoint in this chat.
      .add(HttpApiEndpoint.get("files", "/api/projects/:id/files", { params: idParam, query: { chatId: Schema.optionalKey(Id) }, success: Schema.Array(WorkspaceFile), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("remove", "/api/projects/:id", { params: idParam }))
      .add(HttpApiEndpoint.put("reorder", "/api/projects/order", { payload: ProjectOrder }))
  )
  .add(
    HttpApiGroup.make("agents")
      .add(HttpApiEndpoint.get("list", "/api/agents", { success: Schema.Array(Agent) }))
      .add(HttpApiEndpoint.post("create", "/api/agents", { payload: NewAgent, success: Agent, error: [AdminsOnly, HttpApiError.NotFound, TeamHandleTaken, TeamInvalid] }))
      .add(HttpApiEndpoint.patch("update", "/api/agents/:id", { params: idParam, payload: AgentPatch, success: Agent, error: [AdminsOnly, HttpApiError.NotFound, HttpApiError.Forbidden, TeamHandleTaken, TeamInvalid, LastAgent] }))
      .add(HttpApiEndpoint.get("teams", "/api/teams", { success: Schema.Array(AgentTeam) }))
      .add(HttpApiEndpoint.post("createTeam", "/api/teams", { payload: NewAgentTeam, success: AgentTeam, error: [HttpApiError.NotFound, TeamHandleTaken, TeamInvalid] }))
      .add(HttpApiEndpoint.patch("updateTeam", "/api/teams/:id", { params: idParam, payload: AgentTeamPatch, success: AgentTeam, error: [HttpApiError.NotFound, TeamHandleTaken, TeamInvalid] }))
      .add(HttpApiEndpoint.delete("removeTeam", "/api/teams/:id", { params: idParam }))
      .add(HttpApiEndpoint.delete("remove", "/api/agents/:id", { params: idParam, error: [LastAgent, HttpApiError.Forbidden] }))
      // Spec 042: a stateless draft of new agents from the person's words (nothing is saved; see DraftAgentInput).
      .add(HttpApiEndpoint.post("improveInstructions", "/api/agents/improve-instructions", { payload: ImproveInstructionsInput, success: ImproveInstructionsOutput, error: DraftFailed }))
      .add(HttpApiEndpoint.post("draft", "/api/agents/draft", { payload: DraftAgentInput, success: DraftAgentOutput, error: [HttpApiError.NotFound, DraftFailed] }))
      // A chat with Zorel's Installer (spec 017): Zorel on another computer over SSH, each command approved.
      .add(HttpApiEndpoint.post("installer", "/api/installer", { payload: Schema.Struct({ model: ModelId }), success: Chat }))
      // Its sessions' runs, newest first: each time it worked, in which chat, how long, its steps and tokens.
      .add(HttpApiEndpoint.get("runs", "/api/agents/:id/runs", { params: idParam, success: Schema.Array(AgentRun), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("versions", "/api/agents/:id/versions", { params: idParam, success: Schema.Array(AgentVersion), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("restore", "/api/agents/:id/versions/:n/restore", { params: Schema.Struct({ id: Schema.String, n: Schema.NumberFromString }), success: Agent, error: [AdminsOnly, HttpApiError.NotFound, HttpApiError.Forbidden] }))
  )
  .add(
    HttpApiGroup.make("tasks")
      .add(HttpApiEndpoint.get("list", "/api/tasks", { query: TasksQuery, success: Schema.Array(Task), error: HttpApiError.BadRequest }))
      // Spec 062: every task that came from what people asked in a chat, open or closed, its tasks' own tasks too.
      .add(HttpApiEndpoint.get("ofRequests", "/api/chats/:id/request-tasks", { params: idParam, success: Schema.Array(Task), error: HttpApiError.NotFound }))
      // Spec 063: what agents left running in a chat, the ended ones too, oldest first; and Stop.
      .add(HttpApiEndpoint.get("waits", "/api/chats/:id/waits", { params: idParam, success: Schema.Array(Wait), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("waitOutput", "/api/chats/:id/waits/:wait/output", { params: Schema.Struct({ id: Schema.String, wait: Schema.String }), query: { after: Schema.optionalKey(Schema.NumberFromString) }, success: WaitOutput, error: HttpApiError.NotFound }))
      // Every one running now in the chats the person sees: a request's card says which part waits for one.
      .add(HttpApiEndpoint.get("runningWaits", "/api/waits", { success: Schema.Array(Wait) }))
      .add(HttpApiEndpoint.post("stopWait", "/api/chats/:id/waits/:wait/stop", { params: Schema.Struct({ id: Schema.String, wait: Schema.String }), error: HttpApiError.NotFound }))
      // What happened to the person's agents in the last days, newest first (spec 059). Only theirs.
      .add(HttpApiEndpoint.get("diary", "/api/diary", { success: Schema.Array(DiaryEntry) }))
      // Closing or reopening (the person's own choice): the agent's turn is not stopped.
      .add(HttpApiEndpoint.patch("update", "/api/tasks/:id", { params: idParam, payload: TaskPatch, success: Task, error: HttpApiError.NotFound }))
      // By hand (spec 030): started (its chat, the message, the turn) or planned; a planned one starts later. Starting
      // one already started answers it as it is.
      .add(HttpApiEndpoint.post("create", "/api/tasks", { payload: NewTask, success: Task.pipe(HttpApiSchema.status(201)), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      .add(HttpApiEndpoint.post("start", "/api/tasks/:id/start", { params: idParam, success: Task, error: HttpApiError.NotFound }))
      // Deletes a task with the ones its own chat gave. Their work stops; the conversations stay.
      .add(HttpApiEndpoint.delete("remove", "/api/tasks/:id", { params: idParam, error: HttpApiError.NotFound }))
  )
  // Spec 030 (D11): the person's own suggestions.
  .add(
    HttpApiGroup.make("suggestions")
      .add(HttpApiEndpoint.get("list", "/api/suggestions", { success: Schema.Array(Suggestion) }))
      // The person's choice (onboarding, Ajustes › Sugestões): null until they answer.
      .add(HttpApiEndpoint.get("setting", "/api/suggestions/setting", { success: SuggestionsSetting }))
      .add(HttpApiEndpoint.put("setSetting", "/api/suggestions/setting", { payload: Schema.Struct({ enabled: Schema.Boolean }), success: SuggestionsSetting }))
      .add(HttpApiEndpoint.post("start", "/api/suggestions/:id/start", { params: idParam, payload: SuggestionStart, success: Schema.Struct({ chatId: Id, taskId: Id }), error: [HttpApiError.NotFound, ChatNeedsAgentError] }))
      .add(HttpApiEndpoint.post("hide", "/api/suggestions/:id/hide", { params: idParam, error: HttpApiError.NotFound }))
  )
  .add(
    HttpApiGroup.make("agenda")
      .add(HttpApiEndpoint.get("list", "/api/agenda", { query: AgendaQuery, success: Agenda, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.post("create", "/api/agenda/meetings", { payload: NewMeeting, success: AgendaItem, error: [HttpApiError.BadRequest, AgendaFailed] }))
      .add(HttpApiEndpoint.post("startNow", "/api/agenda/meetings/now", { payload: StartMeetingNow, success: MeetingConference, error: AgendaFailed }))
      .add(HttpApiEndpoint.post("addConference", "/api/agenda/meetings/:id/conference", { params: idParam, success: MeetingConference, error: AgendaFailed }))
      .add(HttpApiEndpoint.get("conference", "/api/agenda/meetings/:id/conference", { params: idParam, success: MeetingConference, error: AgendaFailed }))
      .add(HttpApiEndpoint.patch("update", "/api/agenda/meetings/:id", { params: idParam, payload: MeetingPatch, success: AgendaItem, error: [HttpApiError.BadRequest, AgendaFailed] }))
      .add(HttpApiEndpoint.delete("deleteMeeting", "/api/agenda/meetings/:id", { params: idParam, error: AgendaFailed }))
      // Spec 032: Zorel's own Google sign-in. connect → the URL to open (AgendaFailed when no client id is configured);
      // `drive=1` also asks to make files in their Drive (sending a sheet to Google Sheets).
      .add(HttpApiEndpoint.get("google", "/api/agenda/google", { success: GoogleAccount }))
      .add(HttpApiEndpoint.post("googleConnect", "/api/agenda/google/connect", { query: { drive: Schema.optionalKey(Schema.Literal("1")) }, success: GoogleConnect, error: AgendaFailed }))
      .add(HttpApiEndpoint.delete("googleDisconnect", "/api/agenda/google", { success: GoogleAccount }))
      // The Google OAuth client, one per Zorel (a team server's: set by an owner/admin, every person then connects their own
      // account with it); the secret is never returned. team: a team server; canEdit: the caller may set it.
      .add(HttpApiEndpoint.get("googleClient", "/api/agenda/google/client", { success: GoogleClientInfo }))
      .add(HttpApiEndpoint.put("setGoogleClient", "/api/agenda/google/client", { payload: GoogleClientInput, success: GoogleClientInfo, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.delete("clearGoogleClient", "/api/agenda/google/client", { success: GoogleClientInfo }))
  )
  .add(
    HttpApiGroup.make("pages")
      .add(HttpApiEndpoint.get("list", "/api/pages", { success: Schema.Array(Page) }))
      .add(HttpApiEndpoint.post("create", "/api/pages", { payload: NewPage, success: Page, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.patch("update", "/api/pages/:id", { params: idParam, payload: PagePatch, success: Page, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("remove", "/api/pages/:id", { params: idParam }))
      .add(HttpApiEndpoint.get("versions", "/api/pages/:id/versions", { params: idParam, success: Schema.Array(PageVersion), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("restore", "/api/pages/:id/versions/:n/restore", { params: Schema.Struct({ id: Schema.String, n: Schema.NumberFromString }), success: Page, error: HttpApiError.NotFound }))
  )
  .add(
    HttpApiGroup.make("routines")
      .add(HttpApiEndpoint.get("list", "/api/routines", { success: Schema.Array(Routine) }))
      .add(HttpApiEndpoint.post("create", "/api/routines", { payload: NewRoutine, success: Routine, error: [HttpApiError.NotFound, CronInvalid, RoutineInvalid] }))
      .add(HttpApiEndpoint.patch("update", "/api/routines/:id", { params: idParam, payload: RoutinePatch, success: Routine, error: [HttpApiError.NotFound, CronInvalid, RoutineInvalid] }))
      .add(HttpApiEndpoint.delete("remove", "/api/routines/:id", { params: idParam }))
      .add(HttpApiEndpoint.post("run", "/api/routines/:id/run", { params: idParam, error: HttpApiError.NotFound }))
      // A local script or service starts it; the JSON body (if any) goes into the message.
      .add(HttpApiEndpoint.post("hook", "/api/hooks/:token", { params: Schema.Struct({ token: Schema.String }), payload: Schema.optional(Schema.Unknown), error: [HttpApiError.NotFound, RoutineQueueFull] }))
      // Spec 012: a routine's history (newest first, 50 a page) and clearing it; the runs of a range (the week).
      .add(HttpApiEndpoint.get("history", "/api/routines/:id/runs", { params: idParam, query: { before: Schema.optionalKey(Schema.NumberFromString) }, success: Schema.Array(RoutineRun), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("clearHistory", "/api/routines/:id/runs", { params: idParam, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("week", "/api/routine-runs", { query: { from: Schema.NumberFromString, to: Schema.NumberFromString }, success: RoutineWeek, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.get("today", "/api/today", { success: Today }))
      .add(HttpApiEndpoint.post("todayRead", "/api/today/read", { payload: Schema.Struct({ runIds: Schema.Array(Id).check(Schema.isMaxLength(100)) }) }))
      .add(HttpApiEndpoint.post("activity", "/api/activity", { payload: Schema.Struct({ timeZone: Schema.optional(Schema.String.check(Schema.isMaxLength(64))), language: Schema.optional(Schema.Literals(["en", "pt-BR"])) }) }))
      // Spec 013: a routine's flow (synthesized for one saved before flows), saving a new version, an old version.
      .add(HttpApiEndpoint.get("flow", "/api/routines/:id/flow", { params: idParam, success: RoutineFlow, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.put("saveFlow", "/api/routines/:id/flow", { params: idParam, payload: Schema.Struct({ graph: FlowGraph, baseVersion: Schema.NullOr(Schema.Number) }), success: Schema.Struct({ version: Schema.Number }), error: [HttpApiError.NotFound, FlowInvalid, FlowConflict] }))
      .add(HttpApiEndpoint.get("flowVersion", "/api/routines/:id/flow/versions/:n", { params: Schema.Struct({ id: Schema.String, n: Schema.NumberFromString }), success: RoutineFlow, error: HttpApiError.NotFound }))
      // Runs one tool step alone; a write tool is never called (dry: the arguments it would send).
      .add(HttpApiEndpoint.post("testStep", "/api/routines/:id/flow/test-step", { params: idParam, payload: Schema.Struct({ graph: FlowGraph, nodeId: Schema.String }), success: StepTest, error: [HttpApiError.NotFound, FlowInvalid] }))
      // Test now for a trigger: what it would find now (a watch's new items and what the check would let through, or a
      // schedule's next times). Nothing runs and nothing is marked seen.
      // The same for a routine not created yet (the New routine dialog): nothing is seen before, so a watch only learns.
      .add(HttpApiEndpoint.post("testNewTrigger", "/api/routines/test-trigger", { payload: Schema.Struct({ agentId: Id, prompt: Schema.String.check(Schema.isMaxLength(8000)), trigger: TriggerConfig }), success: TriggerTest, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("testTrigger", "/api/routines/:id/flow/test-trigger", { params: idParam, payload: Schema.Struct({ graph: FlowGraph }), success: TriggerTest, error: [HttpApiError.NotFound, FlowInvalid] }))
      // A destination tested without sending: what it would post, with the last result as the text.
      .add(HttpApiEndpoint.post("testDelivery", "/api/routines/:id/delivery/test", { params: idParam, payload: ConnectorDestination, success: StepTest, error: [HttpApiError.NotFound, RoutineInvalid] }))
      .add(HttpApiEndpoint.get("runDetail", "/api/routines/:id/runs/:runId", { params: Schema.Struct({ id: Schema.String, runId: Schema.String }), success: RunDetail, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("stepOutput", "/api/routines/:id/runs/:runId/steps/:stepId/output", { params: Schema.Struct({ id: Schema.String, runId: Schema.String, stepId: Schema.String }), success: Schema.Struct({ text: Schema.String }), error: HttpApiError.NotFound }))
      // Every write that may have gone out when Zorel stopped, across routines (Needs you lists them).
      .add(HttpApiEndpoint.get("uncertain", "/api/routine-steps/uncertain", { success: Schema.Array(Schema.Struct({ routineId: Id, runId: Id, stepId: Id, nodeId: Schema.String, at: Schema.Number })) }))
      // A write that may have gone out: send it again, skip it, or stop the run.
      .add(HttpApiEndpoint.post("resolveStep", "/api/routines/:id/runs/:runId/resolve", { params: Schema.Struct({ id: Schema.String, runId: Schema.String }), payload: Schema.Struct({ stepId: Id, choice: Schema.Literals(["again", "skip", "stop"]) }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
  )
  .add(
    HttpApiGroup.make("chats")
      .add(HttpApiEndpoint.get("list", "/api/chats", { success: Schema.Array(Chat) }))
      .add(HttpApiEndpoint.post("create", "/api/chats", { payload: NewChat, success: Chat, error: [HttpApiError.NotFound, ChatNeedsAgentError] }))
      .add(HttpApiEndpoint.patch("update", "/api/chats/:id", { params: idParam, payload: ChatPatch, success: Chat, error: [HttpApiError.NotFound, ChatNeedsAgentError] }))
      .add(HttpApiEndpoint.delete("remove", "/api/chats/:id", { params: idParam }))
      .add(HttpApiEndpoint.put("reorder", "/api/chats/order", { payload: ChatOrder }))
      // Spec 030: a channel's people; only an owner of the channel (the creator, or anyone given the owner role).
      .add(HttpApiEndpoint.put("people", "/api/chats/:id/people", { params: idParam, payload: ChatPeoplePut, success: Chat, error: [HttpApiError.NotFound, HttpApiError.Forbidden] }))
      .add(HttpApiEndpoint.get("messages", "/api/chats/:id/messages", { params: idParam, query: MessagesQuery, success: Schema.Array(Message) }))
      .add(HttpApiEndpoint.get("context", "/api/chats/:id/context", { params: idParam, success: ContextUsage, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("commands", "/api/chats/:id/commands", { params: idParam, success: Schema.Array(EngineCommand), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("terminals", "/api/chats/:id/terminals", { params: idParam, success: Schema.Array(TerminalSession), error: HttpApiError.NotFound }))
      // The commands the chat's agents ran (the newest 200, oldest first): what the terminal panel lists.
      .add(HttpApiEndpoint.get("runs", "/api/chats/:id/runs", { params: idParam, success: Schema.Array(WorkStep), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("closeTerminal", "/api/chats/:id/terminals/:terminal", { params: Schema.Struct({ id: Schema.String, terminal: Schema.String }) }))
      .add(HttpApiEndpoint.get("git", "/api/chats/:id/git", { params: idParam, success: GitStatus, error: HttpApiError.NotFound }))
      // What isn't committed yet in the chat's folder, file by file.
      .add(HttpApiEndpoint.get("gitDiff", "/api/chats/:id/git/diff", { params: idParam, success: Schema.Array(FileDiff), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitDraft", "/api/chats/:id/git/draft", { params: idParam, payload: Schema.Struct({ kind: Schema.Literals(["commit", "pr"]) }), success: GitDraft, error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitCommit", "/api/chats/:id/git/commit", { params: idParam, payload: Schema.Struct({ message: GitText }), success: Schema.Struct({ sha: Schema.String }), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitPush", "/api/chats/:id/git/push", { params: idParam, error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitPr", "/api/chats/:id/git/pr", { params: idParam, payload: Schema.Struct({ title: GitText.check(Schema.isMaxLength(200)), body: Schema.String.check(Schema.isMaxLength(20_000)) }), success: Schema.Struct({ url: Schema.String }), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitBranch", "/api/chats/:id/git/branch", { params: idParam, payload: Schema.Struct({ name: GitText.check(Schema.isMaxLength(200)) }), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.get("gitBranches", "/api/chats/:id/git/branches", { params: idParam, success: Schema.Array(GitBranch), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("gitCheckout", "/api/chats/:id/git/checkout", { params: idParam, payload: Schema.Struct({ name: GitText.check(Schema.isMaxLength(200)) }), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.get("gitCommitFiles", "/api/chats/:id/git/commits/:sha/files", { params: Schema.Struct({ id: Id, sha: Schema.String.check(Schema.isPattern(/^[0-9a-f]{4,40}$/)) }), success: Schema.Array(GitCommitFile), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.post("enterWorktree", "/api/chats/:id/worktree", { params: idParam, payload: Schema.Struct({ branch: Schema.optionalKey(GitText.check(Schema.isMaxLength(200))) }), error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.delete("leaveWorktree", "/api/chats/:id/worktree", { params: idParam, error: [HttpApiError.NotFound, GitFailed] }))
      // An agent's own worktree in the chat (spec 016): merged into the chat's folder, or thrown away with its branch.
      .add(HttpApiEndpoint.post("mergeAgentWorktree", "/api/chats/:id/agents/:agentId/worktree/merge", { params: { id: Id, agentId: Id }, error: [HttpApiError.NotFound, GitFailed] }))
      .add(HttpApiEndpoint.get("worktrees", "/api/chats/:id/worktrees", { params: idParam, success: Schema.Array(ChannelWorktree), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("discardAgentWorktree", "/api/chats/:id/agents/:agentId/worktree", { params: { id: Id, agentId: Id }, error: [HttpApiError.NotFound, GitFailed] }))
      // "Edit from here": the conversation goes back to before this message of yours (it comes back as text to
      // edit); files: also undo what the later turns changed. Refused while a turn runs.
      .add(HttpApiEndpoint.post("rewind", "/api/chats/:id/rewind", { params: idParam, payload: Schema.Struct({ messageId: Id, files: Schema.Boolean }), success: Schema.Struct({ text: Schema.String }), error: [HttpApiError.NotFound, HttpApiError.Conflict, UndoConflict] }))
      .add(HttpApiEndpoint.get("search", "/api/search", { query: Schema.Struct({ q: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(200)) }), success: Schema.Array(SearchHit) }))
      .add(HttpApiEndpoint.get("scripts", "/api/chats/:id/scripts", { params: idParam, success: Schema.Array(ProjectScript), error: HttpApiError.NotFound }))
      // Run: the person starts the project's server on a free port (a script, or a command with {port}); the URL to open.
      .add(HttpApiEndpoint.post("preview", "/api/chats/:id/preview", { params: idParam, payload: PreviewRequest, success: Schema.Struct({ url: Schema.String }), error: [HttpApiError.NotFound, PreviewFailed] }))
      .add(HttpApiEndpoint.get("servers", "/api/chats/:id/servers", { params: idParam, success: Schema.Array(LocalServer), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("stopServer", "/api/chats/:id/servers/:pid", { params: Schema.Struct({ id: Schema.String, pid: Schema.NumberFromString }), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("openFile", "/api/chats/:id/open", { params: idParam, payload: OpenFile, error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      // A file's text for the viewer: contents null when it's binary or over 1 MB.
      .add(HttpApiEndpoint.get("readFile", "/api/chats/:id/file", { params: idParam, query: { path: RelPath }, success: Schema.Struct({ contents: Schema.NullOr(Schema.String), size: Schema.Number }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      // Find in files: the chat's folder searched (BadRequest: a regex that doesn't compile).
      .add(HttpApiEndpoint.get("findInFiles", "/api/chats/:id/find", { params: idParam, query: FindQuery, success: FindResult, error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      .add(HttpApiEndpoint.put("writeFile", "/api/chats/:id/file", { params: idParam, payload: Schema.Struct({ path: RelPath, contents: Schema.String.check(Schema.isMaxLength(1024 * 1024)) }), success: Schema.Struct({ size: Schema.Number }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      .add(HttpApiEndpoint.post("fs", "/api/chats/:id/fs", { params: idParam, payload: FsOp, success: Schema.Struct({ trashId: Schema.NullOr(Schema.String) }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      .add(HttpApiEndpoint.post("consolidate", "/api/chats/:id/consolidate", { params: idParam, success: Chat, error: [HttpApiError.NotFound, HttpApiError.Conflict] }))
      // What one turn changed in the workspace, and undoing it (restores the files to the checkpoint before it).
      .add(HttpApiEndpoint.get("diff", "/api/turns/:id/diff", { params: idParam, success: TurnDiff, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.get("trace", "/api/turns/:id/trace", { params: idParam, success: Trace, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("undo", "/api/turns/:id/undo", { params: idParam, success: TurnDiff, error: [HttpApiError.NotFound, UndoConflict] }))
  )
  .add(
    HttpApiGroup.make("memories")
      .add(HttpApiEndpoint.get("list", "/api/memories", { success: Schema.Array(Memory) }))
      .add(HttpApiEndpoint.get("map", "/api/memories/map", { query: Schema.Struct({ scope: Schema.optional(Schema.String) }), success: MemoryMap }))
      // A bridge between two maps ("related to"): recall in either crosses it, to that point and its own facts only.
      .add(HttpApiEndpoint.post("connect", "/api/memories/map/links", { payload: Schema.Struct({ a: Id, b: Id }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      .add(HttpApiEndpoint.post("disconnect", "/api/memories/map/links/remove", { payload: Schema.Struct({ a: Id, b: Id }), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("create", "/api/memories", { payload: NewMemory, success: Memory, error: [HttpApiError.BadRequest, HttpApiError.Conflict] }))
      .add(HttpApiEndpoint.patch("update", "/api/memories/:id", { params: idParam, payload: MemoryPatch, success: Memory, error: [HttpApiError.NotFound, HttpApiError.BadRequest, HttpApiError.Conflict] }))
      // Delete for good: only a forgotten one (the record that kept it from being learned again goes too).
      .add(HttpApiEndpoint.delete("remove", "/api/memories/:id", { params: idParam, error: [HttpApiError.NotFound, HttpApiError.Conflict] }))
      .add(HttpApiEndpoint.get("versions", "/api/memories/:id/versions", { params: idParam, success: Schema.Array(MemoryVersion), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("restore", "/api/memories/:id/restore", { params: idParam, payload: Schema.Struct({ versionId: Id }), success: Memory, error: [HttpApiError.NotFound, HttpApiError.Conflict] }))
  )
  .add(
    HttpApiGroup.make("tools")
      .add(HttpApiEndpoint.get("list", "/api/mcp", { success: Schema.Array(McpServer) }))
      .add(HttpApiEndpoint.post("create", "/api/mcp", { payload: NewMcpServer, success: McpServer, error: [HttpApiError.NotFound, HttpApiError.BadRequest, AdminsOnly] }))
      .add(HttpApiEndpoint.patch("update", "/api/mcp/:id", { params: idParam, payload: McpServerPatch, success: McpServer, error: [HttpApiError.NotFound, HttpApiError.BadRequest, AdminsOnly] }))
      .add(HttpApiEndpoint.delete("remove", "/api/mcp/:id", { params: idParam, error: [HttpApiError.NotFound, AdminsOnly] }))
      // A key connector: this person's own variables (the headers or environment it needs). Empty: disconnect.
      .add(HttpApiEndpoint.put("connect", "/api/mcp/:id/credentials", { params: idParam, payload: Schema.Struct({ env: Schema.Record(Schema.String, Schema.String) }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      // Sign in (oauth connectors): the URL to open in the browser, or null when already signed in.
      .add(HttpApiEndpoint.post("signIn", "/api/mcp/:id/sign-in", { params: idParam, success: Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      // signedIn: oauth servers holding a token; refused: servers whose credentials were rejected (sign in again).
      .add(HttpApiEndpoint.get("signedIn", "/api/mcp/signed-in", { success: Schema.Struct({ signedIn: Schema.Array(Schema.String), refused: Schema.Array(Schema.String), accounts: Schema.Record(Schema.String, Schema.String) }) })) // accounts: server id → the account's e-mail, when the service says (spec 030)
      // Connects and lists the tools, already classified; a connection failure comes in `error`.
      .add(HttpApiEndpoint.get("inspect", "/api/mcp/:id/tools", { params: idParam, success: Schema.Struct({ tools: Schema.Array(ToolInfo), error: Schema.NullOr(Schema.String) }), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("decide", "/api/approvals/:id", { params: idParam, payload: ApprovalDecision, error: [HttpApiError.NotFound, AdminsOnly] }))
      // Spec 013: a connector's tools for the step picker, with each one's state for this agent; and the items a read
      // tool lists, to pick an id by name.
      .add(HttpApiEndpoint.get("catalog", "/api/mcp/:id/catalog", { params: idParam, query: { agentId: Schema.String }, success: Schema.Struct({ tools: Schema.Array(CatalogTool), error: Schema.NullOr(Schema.String) }), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("options", "/api/mcp/:id/options", { params: idParam, payload: Schema.Struct({ tool: Schema.String, args: Schema.Record(Schema.String, Schema.Unknown) }), success: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
  )
  .add(VaultGroup)
  .add(ProgramsGroup)
  .add(WhatsAppGroup)
  .add(MeetingsGroup)
  .add(
    HttpApiGroup.make("accounts")
      .add(HttpApiEndpoint.get("list", "/api/accounts", { success: Schema.Array(ProviderAccount) }))
      .add(HttpApiEndpoint.post("create", "/api/accounts", { payload: NewAccount, success: ProviderAccount }))
      .add(HttpApiEndpoint.patch("update", "/api/accounts/:id", { params: idParam, payload: AccountPatch, success: ProviderAccount, error: HttpApiError.NotFound }))
      // Default accounts can't be removed; removing logs out and deletes the account's folder.
      .add(HttpApiEndpoint.delete("remove", "/api/accounts/:id", { params: idParam, error: [HttpApiError.NotFound, HttpApiError.Conflict] }))
      .add(HttpApiEndpoint.post("login", "/api/accounts/:id/login", { params: idParam, success: LoginStarted, error: [HttpApiError.NotFound, AccountLoginFailed] }))
      // On a server: the code the provider's page showed, typed into the waiting CLI.
      .add(HttpApiEndpoint.post("loginCode", "/api/accounts/:id/login/code", { params: idParam, payload: Schema.Struct({ code: Schema.String.check(Schema.isMaxLength(2000)) }), error: HttpApiError.NotFound }))
      // Reads the account's limit windows now (cached for 4 min, unless `fresh`; failures back off up to 1 h).
      .add(HttpApiEndpoint.post("limits", "/api/accounts/:id/limits", { params: idParam, query: { fresh: Schema.optionalKey(Schema.Literals(["1"])) }, success: ProviderAccount, error: HttpApiError.NotFound }))
  )
  .add(
    HttpApiGroup.make("settings")
      .add(HttpApiEndpoint.get("models", "/api/models", { success: Schema.Array(ModelInfo) }))
      .add(HttpApiEndpoint.get("keys", "/api/keys", { success: Schema.Array(KeyInfo) }))
      .add(HttpApiEndpoint.get("audit", "/api/audit", { query: AuditQuery, success: AuditPage })) // one page, newest first
      .add(HttpApiEndpoint.get("storage", "/api/storage", { success: StorageReport }))
      .add(HttpApiEndpoint.get("processes", "/api/processes", { success: ProcessList }))
      .add(HttpApiEndpoint.get("processHistory", "/api/processes/history", { success: Schema.Array(UsageSample) }))
      .add(HttpApiEndpoint.delete("stopProcess", "/api/processes/servers/:pid", { params: Schema.Struct({ pid: Schema.NumberFromString }), error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.delete("closeSession", "/api/processes/sessions/:key", { params: Schema.Struct({ key: Schema.String.check(Schema.isMaxLength(200)) }) }))
      .add(HttpApiEndpoint.delete("closeConnection", "/api/processes/connections/:id", { params: idParam }))
      .add(HttpApiEndpoint.post("cleanStorage", "/api/storage/clean/:id", { params: { id: StorageCleanup }, success: StorageReport }))
      .add(HttpApiEndpoint.get("usage", "/api/usage", { query: { offset: Schema.optionalKey(Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: -840, maximum: 840 }))) }, success: Schema.Array(UsageRow) })) // last USAGE_DAYS days; `offset`: the reader's minutes ahead of UTC, so a day is theirs
      .add(HttpApiEndpoint.get("topTurns", "/api/usage/top", { query: { since: Schema.NumberFromString }, success: Schema.Array(TopTurn) }))
      .add(HttpApiEndpoint.get("preferences", "/api/preferences", { success: Preferences }))
      .add(HttpApiEndpoint.get("fileSkills", "/api/skills/files", { success: Schema.Array(FileSkill) }))
      .add(HttpApiEndpoint.patch("pickFileSkill", "/api/skills/files", { payload: Schema.Struct({ path: Schema.String.check(Schema.isMaxLength(2000)), enabled: Schema.Boolean, agents: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(50))) }), success: Schema.Array(FileSkill), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
      // Pause everything: running turns stop, new ones wait queued, routines wait; false resumes.
      .add(HttpApiEndpoint.put("pause", "/api/pause", { payload: Schema.Struct({ paused: Schema.Boolean }) }))
      .add(HttpApiEndpoint.put("nativeSkills", "/api/preferences/native-skills", { payload: Schema.Struct({ enabled: Schema.Boolean }), success: Preferences }))
      .add(HttpApiEndpoint.put("timeProfile", "/api/preferences/time", { payload: TimeProfileInput, success: Preferences, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.put("memoryModel", "/api/preferences/memory-model", { payload: Schema.Struct({ model: Schema.Union([ModelId, Schema.Literal("")]) }), success: Preferences }))
      // The four limits below: their bounds come from LIMITS (limits.ts); the routes and payloads stay spelled out.
      .add(HttpApiEndpoint.put("maxRunning", "/api/preferences/max-running", { payload: Schema.Struct({ value: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxRunning.min, maximum: LIMITS.maxRunning.max })) }), success: Preferences }))
      // How many of one chat's agents may work at once; 0 = no limit.
      .add(HttpApiEndpoint.put("maxPerChat", "/api/preferences/max-per-chat", { payload: Schema.Struct({ value: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxPerChat.min, maximum: LIMITS.maxPerChat.max })) }), success: Preferences }))
      .add(HttpApiEndpoint.put("maxOpenTasks", "/api/preferences/max-open-tasks", { payload: Schema.Struct({ value: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.maxOpenTasks.min, maximum: LIMITS.maxOpenTasks.max })) }), success: Preferences }))
      // Automatic turns per agent per hour (routines, webhooks, watches, schedules); 0 = no limit.
      .add(HttpApiEndpoint.put("maxAutomatic", "/api/preferences/max-automatic", { payload: Schema.Struct({ value: Schema.Int.check(Schema.isGreaterThanOrEqualTo(LIMITS.maxAutomaticPerHour.min)) }), success: Preferences }))
      // Input tokens past which a chat's session starts over from its summary.
      .add(HttpApiEndpoint.put("sessionMaxContext", "/api/preferences/session-max-context", { payload: Schema.Struct({ value: Schema.Int.check(Schema.isBetween({ minimum: LIMITS.sessionMaxContext.min, maximum: LIMITS.sessionMaxContext.max })) }), success: Preferences }))
      // The default backup models (§6.1): an agent with an empty list of its own falls back to these.
      .add(HttpApiEndpoint.put("failover", "/api/preferences/failover", { payload: Schema.Struct({ failover: FailoverList }), success: Preferences }))
      .add(HttpApiEndpoint.post("acceptFailoverTerms", "/api/preferences/failover-terms", { success: Preferences }))
      .add(HttpApiEndpoint.put("setKey", "/api/keys/:name", { params: { name: Schema.String }, payload: KeyInput, error: HttpApiError.NotFound }))
      // An agent's own computer (spec 009): the container engine found, and erasing an agent's computers.
      .add(HttpApiEndpoint.get("computer", "/api/computer", { success: ComputerStatus }))
      .add(HttpApiEndpoint.post("eraseComputer", "/api/computer/erase/:id", { params: idParam }))
      // An agent's computer from its page: what it's doing now, start it, restart it, open its own folder here.
      .add(HttpApiEndpoint.get("computerState", "/api/computer/:id/state", { params: idParam, success: ComputerState, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("computerStart", "/api/computer/:id/start", { params: idParam, success: ComputerState, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("computerRestart", "/api/computer/:id/restart", { params: idParam, success: ComputerState, error: HttpApiError.NotFound }))
      .add(HttpApiEndpoint.post("computerOpen", "/api/computer/:id/open", { params: idParam, error: HttpApiError.NotFound }))
      // Computer apps (spec 008): agent-desktop's state, its in-app install, the macOS permission guide, open apps.
      .add(HttpApiEndpoint.get("desktop", "/api/desktop", { success: DesktopStatus }))
      .add(HttpApiEndpoint.post("installDesktop", "/api/desktop/install", { success: DesktopStatus, error: DesktopInstallFailed }))
      // An agent CLI with a single-program build (Antigravity, OpenCode): downloaded from its official source and checked.
      .add(HttpApiEndpoint.post("installCli", "/api/cli/:id/install", { params: { id: CliIdSchema }, error: CliInstallFailed }))
      // The CLIs' versions against the latest (read at most every few hours; `fresh` reads the sources now).
      .add(HttpApiEndpoint.get("cliStatus", "/api/cli", { query: { fresh: Schema.optionalKey(Schema.Literals(["1"])) }, success: Schema.Array(CliState) }))
      // The installs under way: how much of each download arrived (0 to 1; 1: being checked and put in place).
      .add(HttpApiEndpoint.get("cliInstalling", "/api/cli/installing", { success: Schema.Record(Schema.String, Schema.Number) }))
      // A hosted server's version against the latest release (admins).
      .add(HttpApiEndpoint.get("serverVersion", "/api/version", { success: ServerVersion }))
      // Asks this machine's update service for the latest version (setup/auto.ts); without one, nothing happens.
      .add(HttpApiEndpoint.post("updateServer", "/api/version/update", { query: { when: Schema.optionalKey(UpdateWhen) }, success: ServerVersion }))
      .add(HttpApiEndpoint.post("desktopGuide", "/api/desktop/guide"))
      .add(HttpApiEndpoint.get("desktopRunning", "/api/desktop/running", { success: Schema.Array(Schema.String) }))
      // The apps installed on this computer (names), for picking which an agent may use.
      .add(HttpApiEndpoint.get("installedApps", "/api/desktop/apps", { success: Schema.Array(InstalledApp) }))
      // Telegram channel (spec 007): the bot token goes through setKey (TELEGRAM_BOT_TOKEN); pairing here.
      .add(HttpApiEndpoint.get("telegram", "/api/channels/telegram", { success: TelegramStatus }))
      .add(HttpApiEndpoint.post("telegramPair", "/api/channels/telegram/pair", { success: TelegramStatus }))
      .add(HttpApiEndpoint.delete("telegramUnpair", "/api/channels/telegram/users", { success: TelegramStatus }))
      .add(HttpApiEndpoint.put("telegramAgent", "/api/channels/telegram/agent", { payload: Schema.Struct({ agentId: Id }), success: TelegramStatus, error: HttpApiError.NotFound }))
  )
  .add(
    // Spec 023: copying items between workspaces. items: a comma list of BUNDLE_ITEMS (absent: all). Importing is the
    // owner's alone (on a team server, the server's owner); everything arrives inert (connectors off and signed out,
    // routines paused, full access → ask).
    HttpApiGroup.make("workspace")
      .add(HttpApiEndpoint.get("bundle", "/api/workspace/bundle", { query: { items: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))) }, success: WorkspaceBundle, error: HttpApiError.BadRequest }))
      .add(HttpApiEndpoint.post("importBundle", "/api/workspace/bundle", { payload: WorkspaceBundle, success: WorkspaceBundleSummary, error: HttpApiError.Forbidden }))
  )

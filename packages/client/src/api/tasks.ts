// The engine's tasks endpoints (spec 036 phase 2): tasks, the person's suggestions, and the few lists the Tasks screen
// derives a task's live state from (chats, approvals, statuses) or a new task's choices from (projects, agents).
import { Chat, Preferences, Project, Routine, Suggestion, Task, Wait, WaitOutput, type NewTask } from "@zorel/contracts"
import { Approval, ChatStatus } from "@zorel/contracts/events"
import { Schema } from "effect"
import type { Client, EngineError } from "../client"

export type { Approval, Chat, ChatStatus, NewTask, Project, Routine, Suggestion, Task, Wait }

/** A closed task is `done` (the person's choice) or `dropped`; null reopens it. */
type TaskClosed = "done" | "dropped" | null

const Started = Schema.Struct({ chatId: Schema.String, taskId: Schema.String })

export const tasksApi = (client: Client) => ({
  /** The open tasks. */
  open: () => client.get("/api/tasks?open=1", Schema.Array(Task)),
  /** The closed tasks, newest first, as far as `limit` (Todas and the board's Done column read the last 100). */
  closed: (limit = 100) => client.get(`/api/tasks?open=0&limit=${limit}`, Schema.Array(Task)),
  /** Every task that came from what people asked in a chat, open or closed, its tasks' own tasks too (spec 062). */
  ofRequests: (chatId: string) => client.get(`/api/chats/${encodeURIComponent(chatId)}/request-tasks`, Schema.Array(Task)),
  /** What agents left running in a chat (spec 063), the ended ones too, oldest first. */
  waits: (chatId: string) => client.get(`/api/chats/${encodeURIComponent(chatId)}/waits`, Schema.Array(Wait)),
  /** Every one running now, in any chat the person sees. */
  runningWaits: () => client.get("/api/waits", Schema.Array(Wait)),
  /** What one printed, its last part; `after` is the size already read (no text comes when nothing is new). */
  waitOutput: (chatId: string, id: string, after?: number) =>
    client.get(`/api/chats/${encodeURIComponent(chatId)}/waits/${encodeURIComponent(id)}/output${after === undefined ? "" : `?after=${after}`}`, WaitOutput),
  /** Stops one, with all it started; its agent is told. */
  stopWait: (chatId: string, id: string) => client.post(`/api/chats/${encodeURIComponent(chatId)}/waits/${encodeURIComponent(id)}/stop`, {}, Schema.Unknown),
  /** Closing or reopening is the person's choice: the agent's turn is not stopped. */
  close: (id: string, closed: TaskClosed) => client.patch(`/api/tasks/${encodeURIComponent(id)}`, { closed }, Task),
  /** Deletes a task and the ones its own chat gave: their work stops, the conversations stay. */
  remove: (id: string) => client.remove(`/api/tasks/${encodeURIComponent(id)}`),
  /** A task made by hand: started (its chat, its message, its turn) or planned (`start: false`). */
  create: (body: NewTask) => client.post("/api/tasks", body, Task),
  /** Starts a planned task; starting one already started answers it as it is. */
  start: (id: string) => client.post(`/api/tasks/${encodeURIComponent(id)}/start`, {}, Task),

  /** The person's own suggestions (only they see them); the screen shows the open ones. */
  suggestions: () => client.get("/api/suggestions", Schema.Array(Suggestion)),
  /** Iniciar: the agent takes it in a new private channel (optionally in a project). */
  startSuggestion: (id: string, agentId: string, projectId?: string | null) =>
    client.post(`/api/suggestions/${encodeURIComponent(id)}/start`, projectId ? { agentId, projectId } : { agentId }, Started),
  /** Ocultar: it never comes back. */
  hideSuggestion: (id: string) => client.post(`/api/suggestions/${encodeURIComponent(id)}/hide`, {}, Schema.Unknown),

  // What a task's live state and the new-task dialog read.
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  projects: () => client.get("/api/projects", Schema.Array(Project)),
  routines: () => client.get("/api/routines", Schema.Array(Routine)),
  /** The person's time profile (the agenda's quiet hours and usual day start). */
  preferences: () => client.get("/api/preferences", Preferences),
  /** The open approvals of every chat the person sees. */
  approvals: () => client.rpc("approvals", undefined, Schema.Array(Approval)),
  /** A chat's status each time it changes (live only: the engine sends no snapshot). Returns the stop function. */
  statuses: (onItem: (status: ChatStatus) => void, onError?: (error: EngineError) => void) =>
    client.stream("subscribeStatus", undefined, ChatStatus, onItem, onError)
})

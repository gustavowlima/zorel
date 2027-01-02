import type { Access, AgentWorktree, Effort, TaskCheck } from "@zorel/contracts"
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { Effect } from "effect"
import { chats, devices, messages, suggestions, tasks, turns } from "../schema"
import { WEB_ABSOLUTE_MS, WEB_IDLE_MS } from "#server/server-mode/server-mode"
import type { TaskQuestion } from "#server/runtime/tasks"
import { now, defined } from "./shared"
import type { Core } from "./core"

const TEAM_TASKS_MAX = 200

// Tasks' reports and state, push tokens, and the chat updates (settings, worktrees, summary, learning, removal).
export const tasksRepo = ({ db, chat, setMembers }: Core) => ({
  // A hand-off's report came back: its outcome on the open task. The task stays open whatever the outcome: "done" puts
  // it in Sua vez until the person reviews it and closes it (spec 030, D8). Answers the chats the reported open tasks
  // live in (D15: their owner hears "Sua vez").
  reportTask: (taskChatId: string, outcome: "done" | "partial" | "blocked") =>
    Effect.orDie(
      db
        .update(tasks)
        .set({ outcome, updatedAt: now() })
        .where(and(eq(tasks.taskChatId, taskChatId), isNull(tasks.closed)))
        .returning({ chatId: tasks.chatId })
        .pipe(Effect.map((rows) => rows.map((r) => r.chatId)))
    ),
  // Spec 053: a review's verdict, read by the server from the reviewer's report (null: none readable). A review that finished
  // (closed) keeps what was recorded: a later message in its chat changes nothing.
  setVerdict: (taskChatId: string, verdict: "approved" | "changes_requested" | "blocked" | null) =>
    Effect.orDie(
      db
        .update(tasks)
        .set({ verdict, updatedAt: now() })
        .where(and(eq(tasks.taskChatId, taskChatId), eq(tasks.kind, "review"), isNull(tasks.closed)))
        .returning({ id: tasks.id, round: tasks.round, agentId: tasks.agentId, chatId: tasks.chatId, byAgentId: tasks.byAgentId })
        .pipe(Effect.map((r) => r[0]))
    ),
  // The reviews an agent asked of a reviewer in a chat, newest first (the rounds it used, the last verdict).
  reviewsAsked: (chatId: string, byAgentId: string, reviewerId?: string) =>
    Effect.orDie(
      db
        .select()
        .from(tasks)
        .where(and(eq(tasks.chatId, chatId), eq(tasks.kind, "review"), eq(tasks.byAgentId, byAgentId), reviewerId === undefined ? undefined : eq(tasks.agentId, reviewerId)))
        .orderBy(desc(tasks.createdAt))
    ),
  // Spec 030 (D15): the push tokens of a person's active phones.
  pushTokens: (personId: string) =>
    Effect.orDie(
      db
        .select({ token: devices.pushToken })
        .from(devices)
        .where(and(eq(devices.personId, personId), eq(devices.state, "active"), eq(devices.kind, "phone"), isNotNull(devices.pushToken)))
        .pipe(Effect.map((rows) => rows.map((r) => r.token!)))
    ),
  // The web push subscriptions of a person's signed-in browsers (web-push.ts), each in its device's push token. A browser
  // whose session ran out hears nothing until it signs in again.
  browserPushes: (personId: string) =>
    Effect.orDie(
      db
        .select({ subscription: devices.pushToken })
        .from(devices)
        .where(and(eq(devices.personId, personId), eq(devices.state, "active"), eq(devices.kind, "browser"), isNotNull(devices.pushToken), gt(devices.usedAt, Date.now() - WEB_IDLE_MS), gt(devices.createdAt, Date.now() - WEB_ABSOLUTE_MS)))
        .pipe(Effect.map((rows) => rows.map((r) => ({ subscription: r.subscription! }))))
    ),
  dropBrowserPush: (subscription: string) => Effect.orDie(db.update(devices).set({ pushToken: null }).where(eq(devices.pushToken, subscription)).pipe(Effect.asVoid)),
  // A planned task (no chat of its own) starts: its chat, once. Answers whether it was still planned.
  setTaskChat: (id: string, taskChatId: string) =>
    Effect.orDie(db.update(tasks).set({ taskChatId, updatedAt: now() }).where(and(eq(tasks.id, id), isNull(tasks.taskChatId))).returning({ id: tasks.id }).pipe(Effect.map((rows) => rows.length > 0))),
  // What agents wrote on a chat's board and nobody has begun (spec 058), oldest first: goals and planned parts. One with a
  // chat or a turn of its own is a hand-off; one without byAgentId is the person's, theirs to start.
  plannedTasks: (chatId: string) =>
    Effect.orDie(
      db
        .select()
        .from(tasks)
        .where(and(eq(tasks.chatId, chatId), isNull(tasks.closed), isNull(tasks.taskChatId), isNotNull(tasks.byAgentId), eq(tasks.kind, "work"), sql`not exists (select 1 from turns t where t.task_id = ${tasks.id})`))
        .orderBy(asc(tasks.createdAt))
    ),
  setTaskTurn: (taskChatId: string, turnId: string) => Effect.orDie(db.update(chats).set({ taskTurn: turnId, taskReport: null }).where(eq(chats.id, taskChatId)).pipe(Effect.asVoid)),
  // Spec 066: every task of a person's message, its tasks' own too, oldest first.
  tasksOfRequest: (requestId: string) => Effect.orDie(db.select().from(tasks).where(eq(tasks.requestId, requestId)).orderBy(asc(tasks.createdAt)).limit(TEAM_TASKS_MAX)),
  // The task a chat was made for (a hand-off's own chat).
  taskOfChat: (taskChatId: string) => Effect.orDie(db.select().from(tasks).where(eq(tasks.taskChatId, taskChatId)).limit(1).pipe(Effect.map((r) => r[0]))),
  // An earlier hand-off goes on in its own chat (spec 055): open again, with nothing left of its last report or question.
  // taskOf: the chat that waits for its answer (null: none).
  reopenTask: (id: string, taskChatId: string, taskOf: string | null) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(tasks).set({ closed: null, closedAt: null, outcome: null, updatedAt: now() }).where(eq(tasks.id, id))
          yield* tx.update(chats).set({ taskOf, taskQuestion: null }).where(eq(chats.id, taskChatId))
        })
      )
    ),
  // Whether the task's result already went back to whoever asked.
  hasReported: (taskChatId: string) => Effect.orDie(db.select({ report: chats.taskReport }).from(chats).where(eq(chats.id, taskChatId)).pipe(Effect.map((r) => !!r[0]?.report))),
  setTaskQuestion: (taskChatId: string, question: TaskQuestion) => Effect.orDie(db.update(chats).set({ taskQuestion: question }).where(eq(chats.id, taskChatId)).pipe(Effect.asVoid)),
  // The questions still waiting for an asker's turn, with that turn's state (null: it is gone, with its chat).
  pendingQuestions: (turnId?: string) =>
    Effect.orDie(
      db
        .select({ chatId: chats.id, question: chats.taskQuestion, state: turns.state, outside: turns.outside })
        .from(chats)
        .leftJoin(turns, eq(turns.id, sql`json_extract(${chats.taskQuestion}, '$.turnId')`))
        .where(turnId === undefined ? sql`json_extract(${chats.taskQuestion}, '$.turnId') is not null` : sql`json_extract(${chats.taskQuestion}, '$.turnId') = ${turnId}`)
        .pipe(Effect.map((rows) => rows.map((r) => ({ ...r, question: r.question! }))))
    ),
  // What counts as done changes from what it is now: two calls at once lose nothing.
  editChecks: (id: string, edit: (checks: ReadonlyArray<TaskCheck>) => ReadonlyArray<TaskCheck>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          const [row] = yield* tx.select({ checks: tasks.checks }).from(tasks).where(eq(tasks.id, id))
          const checks = edit(row?.checks ?? [])
          yield* tx.update(tasks).set({ checks, updatedAt: now() }).where(eq(tasks.id, id))
          return checks
        })
      )
    ),
  setTaskTitle: (id: string, title: string) => Effect.orDie(db.update(tasks).set({ title, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
  // A hand-off by mention reports on its own task (it has no task chat to report from): partial or blocked, task open.
  setTaskOutcome: (id: string, outcome: "partial" | "blocked" | null) => Effect.orDie(db.update(tasks).set({ outcome, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
  // The person closes a task ("done" or "dropped") or reopens it (null). The last report's outcome stays.
  setTaskClosed: (id: string, closed: "done" | "dropped" | null) =>
    Effect.orDie(
      Effect.gen(function* () {
        const at = now()
        yield* db.update(tasks).set({ closed, closedAt: closed === null ? null : at, updatedAt: at }).where(eq(tasks.id, id))
      })
    ),
  // The person deletes a task, with the tasks its own chat gave, all the way down (part of its work: they would report to
  // it). The conversations stay, but no longer owe a report or continue after a usage limit, and nothing keeps the ids.
  // Answers what may still be at work, for the caller to stop: the tasks' own chats, and the turns of hand-offs by mention.
  removeTask: (id: string) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          const ids: string[] = []
          const own: string[] = []
          let level = yield* tx.select({ id: tasks.id, taskChatId: tasks.taskChatId }).from(tasks).where(eq(tasks.id, id))
          while (level.length) {
            ids.push(...level.map((t) => t.id))
            const next = level.flatMap((t) => (t.taskChatId ? [t.taskChatId] : []))
            own.push(...next)
            level = next.length ? yield* tx.select({ id: tasks.id, taskChatId: tasks.taskChatId }).from(tasks).where(inArray(tasks.chatId, next)) : []
          }
          const linked = yield* tx.update(turns).set({ taskId: null }).where(inArray(turns.taskId, ids)).returning({ id: turns.id, chatId: turns.chatId, state: turns.state })
          yield* tx.update(suggestions).set({ taskId: null }).where(inArray(suggestions.taskId, ids))
          yield* tx.update(chats).set({ taskOf: null, taskQuestion: null, resumeAt: null }).where(inArray(chats.id, own))
          yield* tx.delete(tasks).where(inArray(tasks.id, ids))
          return { chats: own, turns: linked.filter((t) => t.state === "queued" || t.state === "running") }
        })
      )
    ),
  updateChat: (id: string, input: { resumeAt?: null | undefined; title?: string | undefined; model?: string | undefined; modelPinned?: boolean | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; access?: Access | null | undefined; agentIds?: ReadonlyArray<string> | undefined }) =>
    Effect.gen(function* () {
      yield* db.transaction((tx) =>
        Effect.gen(function* () {
          const set = defined({ title: input.title, model: input.model, modelPinned: input.modelPinned, accountId: input.accountId, effort: input.effort, access: input.access, resumeAt: input.resumeAt })
          if (Object.keys(set).length) yield* tx.update(chats).set(set).where(eq(chats.id, id))
          if (input.agentIds) yield* setMembers(tx, id, input.agentIds)
        })
      )
      return yield* chat(id)
    }).pipe(Effect.orDie),
  setResumeAt: (id: string, resumeAt: number | null) => Effect.orDie(db.update(chats).set({ resumeAt }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
  // Chats whose usage-limit pause is over.
  dueResumes: (at: number) => Effect.orDie(db.select({ id: chats.id, resumeAt: chats.resumeAt }).from(chats).where(sql`${chats.resumeAt} <= ${at}`)),
  setWorktree: (id: string, worktree: string | null) => Effect.orDie(db.update(chats).set({ worktree }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
  // Chats with a part waiting for the project folder to be free (spec 060).
  chatsWithReadyParts: () => Effect.orDie(db.select({ id: chats.id }).from(chats).where(sql`exists (select 1 from json_each(${chats.agentWorktrees}) where json_extract(value, '$.ready'))`).pipe(Effect.map((rows) => rows.map((r) => r.id)))),
  // An agent's own worktree in a chat (null: back to the chat's folder).
  setAgentWorktree: (id: string, agentId: string, wt: AgentWorktree | null) =>
    Effect.orDie(
      Effect.gen(function* () {
        const row = (yield* db.select({ agentWorktrees: chats.agentWorktrees }).from(chats).where(eq(chats.id, id)))[0]
        if (!row) return
        const { [agentId]: _old, ...rest } = row.agentWorktrees
        yield* db.update(chats).set({ agentWorktrees: wt ? { ...rest, [agentId]: wt } : rest }).where(eq(chats.id, id))
      })
    ),
  setSummary: (id: string, summary: string, until: number) => Effect.orDie(db.update(chats).set({ summary, summaryUntil: until, learnedUntil: sql`max(${chats.learnedUntil}, ${until})` }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
  // Chats with something the person said that no learning has read yet (after both the summary and the last quiet
  // learning): a start schedules their quiet learning, so closing the app doesn't lose it.
  chatsToLearn: () =>
    Effect.orDie(
      db
        .selectDistinct({ id: chats.id })
        .from(chats)
        .innerJoin(messages, eq(messages.chatId, chats.id))
        .where(and(eq(messages.role, "user"), sql`${messages.at} > max(${chats.summaryUntil}, ${chats.learnedUntil})`))
        .pipe(Effect.map((r) => r.map((x) => x.id)))
    ),
  setLearned: (id: string, until: number) => Effect.orDie(db.update(chats).set({ learnedUntil: until }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
  removeChat: (id: string) => Effect.orDie(db.delete(chats).where(eq(chats.id, id)).pipe(Effect.asVoid)),
})

import { type Access, type AgentWorktree, type Effort } from "@zorel/contracts"
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"
import { Effect } from "effect"
import { chats, devices, messages, tasks } from "../schema.ts"
import { now, defined } from "./shared.ts"
import type { Core } from "./core.ts"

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
  // Spec 030 (D15): the push tokens of a person's active phones.
  pushTokens: (personId: string) =>
    Effect.orDie(
      db
        .select({ token: devices.pushToken })
        .from(devices)
        .where(and(eq(devices.personId, personId), eq(devices.state, "active"), eq(devices.kind, "phone"), isNotNull(devices.pushToken)))
        .pipe(Effect.map((rows) => rows.map((r) => r.token!)))
    ),
  // A planned task (no chat of its own) starts: its chat, once. Answers whether it was still planned.
  setTaskChat: (id: string, taskChatId: string) =>
    Effect.orDie(db.update(tasks).set({ taskChatId, updatedAt: now() }).where(and(eq(tasks.id, id), isNull(tasks.taskChatId))).returning({ id: tasks.id }).pipe(Effect.map((rows) => rows.length > 0))),
  setTaskTitle: (id: string, title: string) => Effect.orDie(db.update(tasks).set({ title, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
  // A hand-off by mention reports on its own task (it has no task chat to report from): partial or blocked, task open.
  setTaskOutcome: (id: string, outcome: "partial" | "blocked") => Effect.orDie(db.update(tasks).set({ outcome, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
  // The person closes a task ("done" or "dropped") or reopens it (null). The last report's outcome stays.
  setTaskClosed: (id: string, closed: "done" | "dropped" | null) =>
    Effect.orDie(
      Effect.gen(function* () {
        const at = now()
        yield* db.update(tasks).set({ closed, closedAt: closed === null ? null : at, updatedAt: at }).where(eq(tasks.id, id))
      })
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

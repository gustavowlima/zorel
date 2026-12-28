import type { Access, Effort } from "@zorel/contracts"
import { and, desc, eq, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { pages, chats, messages, tasks } from "../schema"
import { now, taskView } from "./shared"
import type { Core } from "./core"

/** The most tasks a chat's request cards read, the latest ones. */
const REQUEST_TASKS_MAX = 500

export const chatsRepo = ({ db, first, withMembers, chat, setMembers, setPeople, project }: Core) => ({
  // ---------- chats and messages ----------
  chats: () => Effect.orDie(db.select().from(chats).where(eq(chats.hidden, false)).orderBy(desc(chats.createdAt)).pipe(Effect.flatMap(withMembers))),
  // A screen's own conversations (the Builder's) in a project or General: replaced each time the screen opens.
  // Hidden chats (the Builder's) of a project, created before `before` (ms).
  hiddenChats: (projectId: string | null, before: number) =>
    Effect.orDie(db.select({ id: chats.id }).from(chats).where(and(eq(chats.hidden, true), lt(chats.createdAt, before), projectId ? eq(chats.projectId, projectId) : isNull(chats.projectId)))),
  // Only chats already in that group move: a chat never changes project by reordering.
  reorderChats: (projectId: string | null, ids: ReadonlyArray<string>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.forEach(
          ids,
          (id, i) => tx.update(chats).set({ position: i }).where(and(eq(chats.id, id), projectId === null ? isNull(chats.projectId) : eq(chats.projectId, projectId))),
          { discard: true }
        )
      )
    ),
  chat,
  createChat: (input: { projectId: string | null; agentIds: ReadonlyArray<string>; model: string; modelPinned?: boolean | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; access?: Access | null | undefined; hidden?: boolean | undefined; title?: string | undefined; taskOf?: string | null | undefined; taskBy?: string | null | undefined; parentId?: string | null | undefined; ownerId?: string | null | undefined; people?: ReadonlyArray<{ personId: string; role: "owner" | "member" }> | undefined }) =>
    Effect.gen(function* () {
      const id = crypto.randomUUID()
      yield* db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.insert(chats).values({ id, projectId: input.projectId, title: input.title ?? "New chat", model: input.model, modelPinned: input.modelPinned ?? false, accountId: input.accountId ?? null, effort: input.effort ?? null, access: input.access ?? null, hidden: input.hidden ?? false, taskOf: input.taskOf ?? null, taskBy: input.taskBy ?? null, parentId: input.parentId ?? null, ownerId: input.ownerId ?? null, createdAt: now() })
          yield* setMembers(tx, id, input.agentIds)
          if (input.people?.length) yield* setPeople(tx, id, input.ownerId ?? null, input.people) // spec 030: shared from the start
        })
      )
      return (yield* chat(id))!
    }).pipe(Effect.orDie),
  // Tasks still owing a result (zorel_start_task), and closing one once its result went back.
  // Task chats still open; chatId: only the ones that chat gave, id: only that task chat.
  openTasks: (only: { readonly chatId?: string; readonly id?: string } = {}) =>
    Effect.orDie(
      db
        .select({ id: chats.id, taskOf: chats.taskOf, taskBy: chats.taskBy, question: chats.taskQuestion, turn: chats.taskTurn })
        .from(chats)
        .where(and(sql`${chats.taskOf} is not null`, only.chatId === undefined ? undefined : eq(chats.taskOf, only.chatId), only.id === undefined ? undefined : eq(chats.id, only.id)))
    ),
  // A task's report is in (`report`: its message): it waits no more. Answers the task chats of the same turn that still
  // work (spec 058); one transaction, so of two that end together one sees none left.
  closeTask: (id: string, report: string | null = null) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          const [own] = yield* tx.update(chats).set({ taskOf: null, taskReport: report }).where(eq(chats.id, id)).returning({ turn: chats.taskTurn })
          if (!own?.turn) return []
          return (yield* tx.select({ id: chats.id }).from(chats).where(and(eq(chats.taskTurn, own.turn), sql`${chats.taskOf} is not null`))).map((c) => c.id)
        })
      )
    ),
  // Tasks (spec 027): stored are open or closed and the last report's outcome; the live state is derived by the clients.
  // A planned task's text (made by hand, not started): read when it starts.
  taskDetail: (id: string) => Effect.orDie(db.select({ detail: tasks.detail }).from(tasks).where(eq(tasks.id, id)).pipe(Effect.map((r) => r[0]?.detail ?? null))),
  createTask: (input: { chatId: string; taskChatId: string | null; agentId: string; byAgentId: string | null; title: string; detail?: string | null; kind?: "work" | "review"; round?: number; subjectHash?: string | null; tree?: string | null; requestId?: string | null }) =>
    Effect.gen(function* () {
      const at = now()
      const row = { id: crypto.randomUUID(), kind: "work" as const, round: 1, subjectHash: null, tree: null, verdict: null, checks: [], ...input, requestId: input.requestId ?? null, closed: null, outcome: null, createdAt: at, updatedAt: at, closedAt: null }
      yield* db.insert(tasks).values(row)
      return row
    }).pipe(Effect.orDie),
  // Open tasks (newest first), or closed ones (newest closed first, `before` pages them). Filters: a project, a chat.
  // hidden: chats the person doesn't see, left out in the query (before the limit), so a page is full of what they see.
  tasks: (q: { open: boolean; projectId?: string | undefined; chatId?: string | undefined; before?: number | undefined; limit: number; hidden?: ReadonlyArray<string> | undefined }) =>
    Effect.orDie(
      db
        .select({ task: tasks, projectId: chats.projectId, chatTitle: chats.title })
        .from(tasks)
        .innerJoin(chats, eq(chats.id, tasks.chatId))
        .where(
          and(
            q.open ? isNull(tasks.closed) : isNotNull(tasks.closed),
            q.open || q.before === undefined ? undefined : lt(tasks.closedAt, q.before),
            q.projectId === undefined ? undefined : eq(chats.projectId, q.projectId),
            q.chatId === undefined ? undefined : eq(tasks.chatId, q.chatId),
            q.hidden?.length ? notInArray(tasks.chatId, [...q.hidden]) : undefined
          )
        )
        .orderBy(...(q.open ? [desc(tasks.createdAt)] : [desc(tasks.closedAt)]))
        .limit(q.limit)
        .pipe(Effect.map((rows) => rows.map(taskView)))
    ),
  // Every task that came from what people asked in a chat (spec 062), its tasks' own tasks too, oldest first.
  requestTasks: (chatId: string) =>
    Effect.orDie(
      db
        .select({ task: tasks, projectId: chats.projectId, chatTitle: chats.title })
        .from(tasks)
        .innerJoin(chats, eq(chats.id, tasks.chatId))
        .innerJoin(messages, eq(messages.id, tasks.requestId))
        .where(eq(messages.chatId, chatId))
        .orderBy(desc(tasks.createdAt))
        .limit(REQUEST_TASKS_MAX)
        .pipe(Effect.map((rows) => rows.map(taskView).reverse()))
    ),
  task: (id: string) =>
    Effect.orDie(
      db
        .select({ task: tasks, projectId: chats.projectId, chatTitle: chats.title })
        .from(tasks)
        .innerJoin(chats, eq(chats.id, tasks.chatId))
        .where(eq(tasks.id, id))
        .pipe(Effect.map((rows) => (rows[0] ? taskView(rows[0]) : undefined)))
    )
})

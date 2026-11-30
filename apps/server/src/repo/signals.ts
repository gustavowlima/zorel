import { type Access, type AgentWorktree, type Attachment, type Effort, type FileChange, type Message, type Switch } from "@zorel/contracts"
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { attachments, chats, devices, messages, preferences, signals, steps, suggestions, tasks } from "../schema.ts"
import { now, defined } from "./shared.ts"
import { normalize } from "../text.ts"
import type { Core } from "./core.ts"

export const signalsRepo = ({ db, first, chat, setMembers, withFiles, memory, agent }: Core) => ({
  // ---------- signals (spec 033): the central log sources normalize into ----------
  // One row per person + source + kind + key; reading the same item again updates when and what. Answers the row.
  recordSignal: (input: { personId: string; source: string; kind: string; key: string; at: number; payload: Record<string, unknown> }) =>
    Effect.orDie(
      db
        .insert(signals)
        .values({ id: crypto.randomUUID(), ...input, payload: JSON.stringify(input.payload), createdAt: now() })
        .onConflictDoUpdate({ target: [signals.personId, signals.source, signals.kind, signals.key], set: { at: input.at, payload: JSON.stringify(input.payload) } })
        .returning()
        .pipe(Effect.map((rows) => ({ ...rows[0]!, payload: JSON.parse(rows[0]!.payload) as Record<string, unknown> })))
    ),
  // A person's signals at or after `since`, oldest first.
  signalsOf: (personId: string, since: number) =>
    Effect.orDie(
      db
        .select()
        .from(signals)
        .where(and(eq(signals.personId, personId), gte(signals.at, since)))
        .orderBy(asc(signals.at))
        .pipe(Effect.map((rows) => rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> }))))
    ),
  pruneSignals: (before: number) => Effect.orDie(db.delete(signals).where(lt(signals.at, before)).pipe(Effect.asVoid)),
  // ---------- suggestions (spec 030, 033) ----------
  // A suggestion for a person; the same item again (open, started or hidden) is ignored. Answers whether it was new.
  addSuggestion: (input: { ownerId: string; connector: string; source: string; kind: string; sourceKey: string; signalId?: string | null; title: string; detail: string; brief?: string; expiresAt?: number | null }) =>
    Effect.orDie(
      db
        .insert(suggestions)
        .values({ id: crypto.randomUUID(), ...input, state: "open", taskId: null, createdAt: now() })
        .onConflictDoNothing()
        .returning({ id: suggestions.id })
        .pipe(Effect.map((rows) => rows.length > 0))
    ),
  // A person's open, unexpired suggestions, newest first, the five the Hoje list shows.
  suggestionsOf: (ownerId: string) =>
    Effect.orDie(
      db
        .select({ id: suggestions.id, connector: suggestions.connector, kind: suggestions.kind, title: suggestions.title, detail: suggestions.detail, state: suggestions.state, taskId: suggestions.taskId, expiresAt: suggestions.expiresAt, createdAt: suggestions.createdAt })
        .from(suggestions)
        .where(and(eq(suggestions.ownerId, ownerId), eq(suggestions.state, "open"), or(isNull(suggestions.expiresAt), gt(suggestions.expiresAt, now()))))
        .orderBy(desc(suggestions.createdAt))
        .limit(5)
    ),
  // Who turned suggestions on (preference `suggestions:<person>` = "1").
  suggestionsOn: () =>
    Effect.orDie(db.select().from(preferences).where(and(sql`${preferences.key} like 'suggestions:%'`, eq(preferences.value, "1"))).pipe(Effect.map((rows) => rows.map((r) => r.key.slice("suggestions:".length))))),
  suggestion: (id: string) => Effect.orDie(db.select().from(suggestions).where(eq(suggestions.id, id)).pipe(Effect.map(first))),
  setSuggestion: (id: string, set: { state: "started" | "hidden"; taskId?: string | null | undefined }) => Effect.orDie(db.update(suggestions).set(set).where(eq(suggestions.id, id)).pipe(Effect.asVoid)),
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
  // Messages containing the words (newest first). ponytail: LIKE scan; FTS5 like memory_index when chats grow large.
  searchMessages: (q: string, limit = 30) => {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    return Effect.orDie(
      db
        .select({ id: messages.id, chatId: messages.chatId, text: messages.text, at: messages.at })
        .from(messages)
        .where(sql`${messages.text} like ${like} escape '\\'`)
        .orderBy(desc(messages.at))
        .limit(limit)
    )
  },
  // "Edit from here": the message at `at` and everything after it go.
  deleteMessagesFrom: (chatId: string, at: number) => Effect.orDie(db.delete(messages).where(and(eq(messages.chatId, chatId), sql`${messages.at} >= ${at}`)).pipe(Effect.asVoid)),
  removeChat: (id: string) => Effect.orDie(db.delete(chats).where(eq(chats.id, id)).pipe(Effect.asVoid)),
  messages: (chatId: string) => withFiles(db.select().from(messages).where(eq(messages.chatId, chatId)).orderBy(asc(messages.at))),
  // The chat's last n messages, oldest first.
  recentMessages: (chatId: string, n: number) =>
    Effect.map(withFiles(db.select().from(messages).where(eq(messages.chatId, chatId)).orderBy(desc(messages.at)).limit(n)), (rows) => rows.reverse()),
  message: (id: string) => Effect.map(withFiles(db.select().from(messages).where(eq(messages.id, id)).limit(1)), first),
  messagesAfter: (chatId: string, at: number) =>
    withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), gt(messages.at, at))).orderBy(asc(messages.at))),
  // The messages in (after, until] that came from outside (a webhook's body, a watched connector's items): never
  // a memory's proof (spec 011).
  outsideIds: (chatId: string, after = 0, until = Number.MAX_SAFE_INTEGER) =>
    Effect.orDie(
      db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.chatId, chatId), eq(messages.outside, true), gt(messages.at, after), lte(messages.at, until)))
        .pipe(Effect.map((r) => new Set(r.map((x) => x.id))))
    ),
  // attachmentIds: files uploaded to this chat beforehand; linked to the message here.
  addMessage: (
    input: Omit<Message, "id" | "at" | "attachments" | "switches" | "turnId" | "changes" | "revertedAt" | "accountId" | "cost" | "durationMs" | "roundOf"> & {
      durationMs?: number | null | undefined
      attachmentIds?: ReadonlyArray<string> | undefined
      switches?: ReadonlyArray<Switch> | undefined
      turnId?: string | null | undefined
      changes?: ReadonlyArray<FileChange> | undefined
      accountId?: string | null | undefined
      cost?: number | null | undefined
      outside?: boolean | undefined // text from outside (spec 011): kept on the row, not sent to the client
      roundOf?: string | null | undefined
    }
  ) =>
    Effect.gen(function* () {
      const { attachmentIds = [], switches = [], turnId = null, changes = [], accountId = null, cost = null, durationMs = null, outside = false, roundOf = null, ...rest } = input
      const base = { id: crypto.randomUUID(), ...rest, switches, turnId, changes, accountId, cost, durationMs, roundOf, revertedAt: null, at: now() }
      yield* db.insert(messages).values({ ...base, steps: JSON.stringify(base.steps), outside })
      let files: Attachment[] = []
      if (attachmentIds.length) {
        const linked = yield* db
          .update(attachments)
          .set({ messageId: base.id })
          .where(and(inArray(attachments.id, [...attachmentIds]), eq(attachments.chatId, base.chatId), isNull(attachments.messageId)))
          .returning()
        files = linked.map(({ id, name, mime, size }) => ({ id, name, mime, size }))
      }
      return { ...base, attachments: files } satisfies Message
    }).pipe(Effect.orDie)
})

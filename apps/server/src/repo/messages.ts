import type { Attachment, FileChange, Message, Switch } from "@zorel/contracts"
import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm"
import { Effect } from "effect"
import { attachments, chats, messages } from "../schema"
import { now } from "./shared"
import type { Core } from "./core"

// Hidden messages (a quiet routine run's prompt, see turns.promptId) are left out of every list the chat, the agent's
// context and the search read; they stay in the table.
const shown = eq(messages.hidden, false)

const baseOf = (c: string) => c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
/** Each letter with every accented one it is the base of ("a": "ÀÁÂ…"), over the alphabets that have capitals. */
const ACCENTED = new Map<string, string>()
for (let code = 0xc0; code < 0x2000; code++) {
  const c = String.fromCharCode(code)
  const base = /\p{L}/u.test(c) ? baseOf(c) : c
  if (base !== c.toLowerCase()) ACCENTED.set(base, (ACCENTED.get(base) ?? "") + c)
}
/** The words as a GLOB: each letter as itself with any case and accent; `*`, `?` and `[` as they are. */
const anyCase = (q: string) =>
  [...q.normalize("NFC")].map((c) => {
    const base = baseOf(c)
    return /\p{L}/u.test(c) ? `[${c}${c.toLowerCase()}${c.toUpperCase()}${base}${base.toUpperCase()}${ACCENTED.get(base) ?? ""}]` : /[*?[]/.test(c) ? `[${c}]` : c
  }).join("")

export const messagesRepo = ({ db, first, withFiles }: Core) => ({
  // Messages of these chats containing the words, whatever their case or accents (newest first). shortcut: GLOB scan; FTS5 like memory_index when chats grow large.
  searchMessages: (q: string, chatIds: ReadonlyArray<string>, limit = 30) => {
    return Effect.orDie(
      db
        .select({ id: messages.id, chatId: messages.chatId, text: messages.text, at: messages.at })
        .from(messages)
        .where(and(shown, inArray(messages.chatId, [...chatIds]), sql`${messages.text} glob ${`*${anyCase(q)}*`}`))
        .orderBy(desc(messages.at))
        .limit(limit)
    )
  },
  // "Edit from here": the message at `at` and everything after it go.
  deleteMessagesFrom: (chatId: string, at: number) => Effect.orDie(db.delete(messages).where(and(eq(messages.chatId, chatId), sql`${messages.at} >= ${at}`)).pipe(Effect.asVoid)),
  // A quiet routine run's prompt leaves the chat (kept in the table; the run's turn did not reply).
  hideMessages: (ids: ReadonlyArray<string>) => (ids.length ? Effect.orDie(db.update(messages).set({ hidden: true }).where(inArray(messages.id, [...ids])).pipe(Effect.asVoid)) : Effect.void),
  messages: (chatId: string) => withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), shown)).orderBy(asc(messages.at))),
  // The chat's last n messages, oldest first.
  recentMessages: (chatId: string, n: number) =>
    Effect.map(withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), shown)).orderBy(desc(messages.at)).limit(n)), (rows) => rows.reverse()),
  // One page of a chat's history: the n messages in (after, before) closest to `before`, oldest first.
  messagesWindow: (chatId: string, after: number, before: number, n: number) =>
    Effect.map(withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), gt(messages.at, after), sql`${messages.at} < ${before}`, shown)).orderBy(desc(messages.at)).limit(n)), (rows) => rows.reverse()),
  // The reports of one turn's tasks (spec 058) that `reader` hasn't started a turn since, oldest first: the turn's, or the
  // others that came in with a report.
  unreadReports: (of: { readonly turnId: string } | { readonly messageId: string }, reader: string) =>
    Effect.orDie(
      db
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(chats, eq(chats.taskReport, messages.id))
        .where(sql`${"turnId" in of ? sql`${chats.taskTurn} = ${of.turnId}` : sql`${chats.taskTurn} = (select c.task_turn from chats c where c.task_report = ${of.messageId}) and ${messages.id} <> ${of.messageId}`} and not exists (select 1 from turns t where t.chat_id = ${messages.chatId} and t.agent_id = ${reader} and t.started_at > ${messages.at})`)
        .orderBy(asc(messages.at))
        .pipe(Effect.map((rows) => rows.map((r) => r.id)))
    ),
  // The message is read now: it moves to the end of its chat (spec 055).
  bringMessage: (id: string) => Effect.orDie(db.update(messages).set({ at: now() }).where(eq(messages.id, id)).pipe(Effect.asVoid)),
  message: (id: string) => Effect.map(withFiles(db.select().from(messages).where(eq(messages.id, id)).limit(1)), first),
  messagesAfter: (chatId: string, at: number) =>
    withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), gt(messages.at, at), shown)).orderBy(asc(messages.at))),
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
      memoryIds?: ReadonlyArray<string> | undefined // the facts this reply's prompt carried (the memory scorecard)
    }
  ) =>
    Effect.gen(function* () {
      const { attachmentIds = [], switches = [], turnId = null, changes = [], accountId = null, cost = null, durationMs = null, outside = false, roundOf = null, memoryIds = [], ...rest } = input
      const base = { id: crypto.randomUUID(), ...rest, switches, turnId, changes, accountId, cost, durationMs, roundOf, memoryIds, revertedAt: null, at: now() }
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
      const { memoryIds: _, ...message } = base // the reply goes to clients: its facts stay on the server
      return { ...message, attachments: files } satisfies Message
    }).pipe(Effect.orDie)
})

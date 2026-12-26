import type { Chat, Switch } from "@zorel/contracts"
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { Effect } from "effect"
import { projectMembers, agents, chatPeople, chats, messages, turns } from "../schema"
import { now, toTurn, type TurnRow } from "./shared"
import type { Core } from "./core"

export const visibilityRepo = ({ db, first, chat, setPeople, project }: Core) => ({
  // ---------- who sees what (spec 014) ----------
  // A chat's owner and project, for the visibility checks (not part of the Chat contract: the server decides).
  // What decides who sees a chat (visibility.ts): its project, its creator, and for a shared channel its people.
  chatAccess: (id: string) =>
    Effect.orDie(
      Effect.gen(function* () {
        const c = first(yield* db.select({ id: chats.id, projectId: chats.projectId, ownerId: chats.ownerId, visibility: chats.visibility }).from(chats).where(eq(chats.id, id)))
        if (!c) return undefined
        const people = yield* db.select({ personId: chatPeople.personId, role: chatPeople.role }).from(chatPeople).where(eq(chatPeople.chatId, id))
        return { ...c, people }
      })
    ),
  chatAccessAll: () =>
    Effect.orDie(
      Effect.gen(function* () {
        const rows = yield* db.select({ id: chats.id, projectId: chats.projectId, ownerId: chats.ownerId, visibility: chats.visibility }).from(chats)
        const people = yield* db.select({ chatId: chatPeople.chatId, personId: chatPeople.personId, role: chatPeople.role }).from(chatPeople)
        return rows.map((c) => ({ ...c, people: people.filter((p) => p.chatId === c.id).map(({ personId, role }) => ({ personId, role })) }))
      })
    ),
  // Spec 030: a channel's whole list of people (setPeople derives its visibility).
  setChatPeople: (chatId: string, people: ReadonlyArray<{ personId: string; role: "owner" | "member" }>) =>
    Effect.orDie(
      Effect.gen(function* () {
        const row = first(yield* db.select({ ownerId: chats.ownerId }).from(chats).where(eq(chats.id, chatId)))
        if (row) yield* db.transaction((tx) => setPeople(tx, chatId, row.ownerId, people))
      })
    ),
  projectsOf: (personId: string) => Effect.orDie(db.select({ projectId: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.personId, personId)).pipe(Effect.map((r) => r.map((x) => x.projectId)))),
  // What a chat runs next: your own messages (depth 0) before the replies that agents handed to one another (depth > 0),
  // each group in order of arrival. A message of yours never waits behind a chain it didn't start.
  // A chat's queued turns in the order they start: a person's messages before hand-offs, oldest first.
  queuedTurns: (chatId: string) =>
    Effect.orDie(db.select().from(turns).where(and(eq(turns.chatId, chatId), eq(turns.state, "queued"))).orderBy(asc(sql`${turns.depth} > 0`), asc(turns.createdAt))),
  turnsIn: (state: TurnRow["state"]) => Effect.orDie(db.select().from(turns).where(eq(turns.state, state)).orderBy(asc(turns.createdAt))),
  activeTurns: (chatId: string) =>
    Effect.orDie(db.select().from(turns).where(and(eq(turns.chatId, chatId), inArray(turns.state, ["queued", "running"]))).orderBy(asc(turns.createdAt)).pipe(Effect.map((r) => r.map(toTurn)))),
  startTurn: (id: string, treeBefore: string | null = null) =>
    Effect.orDie(db.update(turns).set({ state: "running", startedAt: now(), ...(treeBefore && { treeBefore }) }).where(eq(turns.id, id)).returning().pipe(Effect.map((r) => r[0]!))),
  // Boot recovery and pause: the turn goes back to the queue with its partial text, one more resume on the count.
  requeueTurn: (id: string) =>
    Effect.orDie(db.update(turns).set({ state: "queued", startedAt: null, resumes: sql`${turns.resumes} + 1` }).where(eq(turns.id, id)).pipe(Effect.asVoid)),
  markFirstToken: (id: string) => Effect.orDie(db.update(turns).set({ firstTokenAt: now() }).where(and(eq(turns.id, id), isNull(turns.firstTokenAt))).pipe(Effect.asVoid)),
  savePartial: (id: string, partialText: string) => Effect.orDie(db.update(turns).set({ partialText }).where(eq(turns.id, id)).pipe(Effect.asVoid)),
  finishTurn: (id: string, end: { state: "completed" | "failed" | "interrupted"; error: string | null; messageId: string | null; usage?: { inputTokens: number; outputTokens: number; cachedTokens?: number }; cost?: number | null; route?: { model: string; accountId: string | null; switches: ReadonlyArray<Switch> }; trees?: { treeBefore: string; treeAfter: string } }) =>
    Effect.orDie(
      db
        .update(turns)
        .set({ state: end.state, error: end.error, messageId: end.messageId, endedAt: now(), ...(end.route && end.route), ...(end.trees && end.trees), ...(end.cost !== undefined && { cost: end.cost }), ...(end.usage && { inputTokens: end.usage.inputTokens, outputTokens: end.usage.outputTokens, cachedTokens: end.usage.cachedTokens ?? 0 }) })
        .where(eq(turns.id, id))
        .returning()
        .pipe(Effect.map((r) => toTurn(r[0]!)))
    ),
  toTurn: (r: TurnRow) => toTurn(r)
})

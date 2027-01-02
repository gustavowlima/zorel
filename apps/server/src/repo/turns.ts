import { and, asc, desc, eq, gte, inArray, isNotNull, ne, or, sql } from "drizzle-orm"
import type { Step } from "@zorel/contracts"
import type { SelectionContext } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { modelCalls, chats, messages, tasks, turns } from "../schema"
import { now, type RefKind, type Ref } from "./shared"
import type { Core } from "./core"

const TEAM_TURNS_MAX = 500

// The request a turn works on (spec 062): in a task's own chat, always the task's.
const requestOf = (chatId: string, given: string | null | undefined) => sql<string | null>`coalesce((select ${tasks.requestId} from ${tasks} where ${tasks.taskChatId} = ${chatId} limit 1), ${given ?? null})`

export const turnsRepo = ({ db, first, REF_QUERIES, chat, project, agent }: Core) => ({
  // ---------- turns (per-chat queue) ----------
  // What an id a request names belongs to (spec 014, visibility.ts): its chat, or its scope ("project:…", "agent:…",
  // "user") and owner, or the project of an agent. undefined: no such row (the handler answers "not found").
  refOf: (kind: RefKind, id: string): Effect.Effect<Ref | undefined> => Effect.orDie(REF_QUERIES[kind](id).pipe(Effect.map(first))),
  // The turns a person started that are queued or running now (leaving the team ends them).
  liveTurnsOf: (personId: string) =>
    Effect.orDie(db.select({ id: turns.id, chatId: turns.chatId }).from(turns).where(and(eq(turns.personId, personId), inArray(turns.state, ["queued", "running"])))),
  turnRow: (id: string) => Effect.orDie(db.select().from(turns).where(eq(turns.id, id)).pipe(Effect.map(first))),
  lastRequest: (chatId: string) => Effect.orDie(db.select({ id: turns.requestId }).from(turns).where(and(eq(turns.chatId, chatId), sql`${turns.requestId} is not null`)).orderBy(desc(turns.createdAt)).limit(1).pipe(Effect.map((r) => r[0]?.id ?? undefined))),
  turnByClientId: (clientId: string) => Effect.orDie(db.select().from(turns).where(eq(turns.clientId, clientId)).pipe(Effect.map(first))),
  // route: the agent is picked (router.ts) when the turn starts; agentId is the fallback (the lead).
  retargetTurn: (id: string, to: { agentId: string; model: string; accountId: string | null; routeNote: string }) =>
    Effect.orDie(db.update(turns).set({ ...to, route: false, routeTeamId: null }).where(eq(turns.id, id)).returning().pipe(Effect.map((r) => r[0]!))),
  enqueueTurn: (input: { chatId: string; agentId: string | null; model: string; accountId?: string | null; clientId: string | null; artifactContext?: SelectionContext | null; depth: number; route?: boolean; routeTeamId?: string | null; outside?: boolean; personId?: string | null; roundOf?: string | null; taskId?: string | null; quiet?: boolean; promptId?: string | null; automatic?: boolean; requestId?: string | null | undefined }) =>
    Effect.orDie(db.insert(turns).values({ id: crypto.randomUUID(), ...input, requestId: requestOf(input.chatId, input.requestId), state: "queued", createdAt: now() }).returning().pipe(Effect.map((r) => r[0]!))),
  addModelCalls: (rows: ReadonlyArray<Omit<typeof modelCalls.$inferInsert, "id">>) =>
    rows.length ? Effect.orDie(db.insert(modelCalls).values(rows.map((r) => ({ id: crypto.randomUUID(), ...r }))).pipe(Effect.asVoid)) : Effect.void,
  // A round's turns: the asker's and every teammate's that answered in it.
  roundTurns: (askerTurnId: string) => Effect.orDie(db.select().from(turns).where(or(eq(turns.id, askerTurnId), eq(turns.roundOf, askerTurnId)))),
  // Spec 066: a request's turns in these chats, the newest TEAM_TURNS_MAX, oldest first; and what the agents said at their end.
  turnsOfRequest: (requestId: string, chatIds: ReadonlyArray<string>) =>
    Effect.orDie(db.select().from(turns).where(and(eq(turns.requestId, requestId), inArray(turns.chatId, [...chatIds]))).orderBy(desc(turns.createdAt)).limit(TEAM_TURNS_MAX).pipe(Effect.map((r) => r.reverse()))),
  repliesOf: (chatIds: ReadonlyArray<string>, since: number) =>
    Effect.orDie(db.select({ turnId: messages.turnId, text: messages.text, changes: messages.changes, steps: messages.steps }).from(messages).where(and(inArray(messages.chatId, [...chatIds]), gte(messages.at, since), isNotNull(messages.turnId), eq(messages.role, "assistant"))).orderBy(asc(messages.at)).pipe(Effect.map((rows) => rows.map((r) => ({ ...r, steps: JSON.parse(r.steps) as Step[] }))))),
  modelCallsOf: (turnIds: ReadonlyArray<string>) =>
    turnIds.length ? Effect.orDie(db.select().from(modelCalls).where(inArray(modelCalls.turnId, [...turnIds])).orderBy(asc(modelCalls.turnId), asc(modelCalls.seq))) : Effect.succeed([]),
  // ---------- the hand-off chain (runtime.ts chain) ----------
  chainOf: (chatId: string) =>
    Effect.orDie(db.select({ spent: chats.chainSpent, stall: chats.chainStall, since: chats.chainSince }).from(chats).where(eq(chats.id, chatId)).pipe(Effect.map((r) => r[0] ?? { spent: 0, stall: 0, since: 0 }))),
  // A chained turn: queued and counted against the chain's budget in one write.
  enqueueChained: (input: { chatId: string; agentId: string; model: string; accountId: string | null; depth: number; outside: boolean; personId: string | null; route?: boolean; routeTeamId?: string | null; roundOf?: string | null; taskId?: string | null; promptId?: string | null; followUp?: boolean; waitId?: string; requestId?: string | null | undefined }) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(chats).set({ chainSpent: sql`${chats.chainSpent} + 1` }).where(eq(chats.id, input.chatId))
          return (yield* tx.insert(turns).values({ id: crypto.randomUUID(), ...input, requestId: requestOf(input.chatId, input.requestId), clientId: null, state: "queued", createdAt: now() }).returning())[0]!
        })
      )
    ),
  // New work in the chain (not in a round): the stall count starts again.
  chainProgress: (chatId: string) => Effect.orDie(db.update(chats).set({ chainStall: 0 }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
  // A round closed: no progress in it adds one to the stall count, progress clears it (one write: rounds closing
  // together never lose a count).
  chainRoundClosed: (chatId: string, progress: boolean) =>
    Effect.orDie(db.update(chats).set({ chainStall: progress ? 0 : sql`${chats.chainStall} + 1` }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
  // An agent's last n replies in a chat, oldest first.
  lastReplies: (chatId: string, agentId: string, n: number) =>
    Effect.orDie(
      db.select({ text: messages.text }).from(messages).where(and(eq(messages.chatId, chatId), eq(messages.agentId, agentId), eq(messages.role, "assistant"))).orderBy(desc(messages.at)).limit(n)
        .pipe(Effect.map((r) => r.map((x) => x.text).reverse()))
    ),
  // An agent's last n finished turns' tokens (input + output), newest first: what a new turn's token reservation is based on.
  recentTurnTokens: (agentId: string, n: number) =>
    Effect.orDie(
      db
        .select({ tokens: sql<number>`${turns.inputTokens} + ${turns.outputTokens}` })
        .from(turns)
        .where(and(eq(turns.agentId, agentId), inArray(turns.state, ["completed", "failed", "interrupted"])))
        .orderBy(desc(turns.createdAt))
        .limit(n)
        .pipe(Effect.map((r) => r.map((x) => Number(x.tokens))))
    ),
  // How many of this agent's turns in the chat failed in a row right before this one, since the person last wrote.
  failuresInARow: (row: { id: string; chatId: string; agentId: string | null }) =>
    Effect.orDie(
      db
        .select({ state: turns.state })
        .from(turns)
        .innerJoin(chats, eq(chats.id, turns.chatId))
        .where(and(eq(turns.chatId, row.chatId), sql`${turns.agentId} is ${row.agentId}`, ne(turns.id, row.id), inArray(turns.state, ["completed", "failed", "interrupted"]), sql`${turns.createdAt} >= ${chats.chainSince}`))
        .orderBy(desc(turns.createdAt), sql`${turns}.rowid desc`)
        .limit(10)
        .pipe(Effect.map((rows) => (rows.findIndex((r) => r.state !== "failed") + 1 || rows.length + 1) - 1))
    ),
  // Your message: the chain's budget and stall count start again.
  chainReset: (chatId: string) => Effect.orDie(db.update(chats).set({ chainSpent: 0, chainStall: 0, chainSince: now() }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
  openRound: (turnId: string) => Effect.orDie(db.update(turns).set({ roundState: "open" }).where(eq(turns.id, turnId)).pipe(Effect.asVoid)),
  coverRound: (turnId: string) => Effect.orDie(db.update(turns).set({ roundState: "covered" }).where(and(eq(turns.id, turnId), eq(turns.roundState, "open"))).pipe(Effect.asVoid)),
  roundProgress: (turnId: string) => Effect.orDie(db.update(turns).set({ roundProgress: true }).where(eq(turns.id, turnId)).pipe(Effect.asVoid)),
  // The round's teammates still to answer (queued or running), other than `except`.
  roundPending: (turnId: string, except: string) =>
    Effect.orDie(db.select({ agentId: turns.agentId }).from(turns).where(and(eq(turns.roundOf, turnId), ne(turns.id, except), inArray(turns.state, ["queued", "running"])))),
  // Closes a round once: of turns ending together, one wins. covered: a teammate already called the asker back.
  closeRound: (turnId: string) =>
    Effect.orDie(
      Effect.gen(function* () {
        for (const state of ["open", "covered"] as const) {
          const hit = first(yield* db.update(turns).set({ roundState: "closed" }).where(and(eq(turns.id, turnId), eq(turns.roundState, state))).returning())
          if (hit) return { covered: state === "covered", progress: hit.roundProgress }
        }
        return undefined
      })
    ),
  // The rounds of a chat still waiting on teammates: the asker and who it waits for.
  openRounds: (chatId: string) =>
    Effect.orDie(
      Effect.gen(function* () {
        const askers = yield* db.select({ id: turns.id, agentId: turns.agentId }).from(turns).where(and(eq(turns.chatId, chatId), inArray(turns.roundState, ["open", "covered"])))
        if (!askers.length) return []
        const on = yield* db.select({ roundOf: turns.roundOf, agentId: turns.agentId }).from(turns).where(and(inArray(turns.roundOf, askers.map((a) => a.id)), inArray(turns.state, ["queued", "running"])))
        return askers.flatMap((a) => {
          const ids = on.filter((t) => t.roundOf === a.id && t.agentId).map((t) => t.agentId!)
          return a.agentId && ids.length ? [{ agentId: a.agentId, on: ids }] : []
        })
      })
    )
})

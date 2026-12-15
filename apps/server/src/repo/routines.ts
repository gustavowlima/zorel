import type { FlowGraph, RoutineWatch } from "@zorel/contracts"
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { routineRuns, routineRunSteps, routineVersions, routines, messages } from "../schema.ts"
import { now, ROUTINE_DEFAULTS, defined, type RunRow, type StepRow, type RoutineSettings } from "./shared.ts"
import type { Core } from "./core.ts"

export const routinesRepo = ({ db, first, chat, agent, addVersion, keep }: Core) => ({
  // ---------- routines (phase 7) ----------
  routines: () => Effect.orDie(db.select().from(routines).orderBy(asc(routines.createdAt))),
  routine: (id: string) => Effect.orDie(db.select().from(routines).where(eq(routines.id, id)).pipe(Effect.map(first))),
  routineByToken: (token: string) => Effect.orDie(db.select().from(routines).where(eq(routines.token, token)).pipe(Effect.map(first))),
  createRoutine: (input: { agentId: string; chatId: string; name: string; prompt: string; cron: string | null; token: string | null; nextRunAt: number | null; watch: RoutineWatch | null } & { [K in keyof RoutineSettings]?: RoutineSettings[K] | undefined }) =>
    Effect.gen(function* () {
      const r = { id: crypto.randomUUID(), ...ROUTINE_DEFAULTS, ...defined(input), watchSeen: null, watchAt: null, enabled: true, lastRunAt: null, lastStatus: null, dayRanOn: null, version: null, schedule: null, watchEvery: 5, createdAt: now() } as typeof routines.$inferSelect
      yield* db.insert(routines).values(r)
      return r
    }).pipe(Effect.orDie),
  updateRoutine: (id: string, input: { [K in "name" | "prompt" | "cron" | "token" | "watch" | "watchSeen" | "watchAt" | "enabled" | "nextRunAt" | "lastRunAt" | "lastStatus" | "onDayStart" | "dayRanOn" | "lookFirst" | "delivery" | "tell" | "urgent" | "version" | "schedule" | "watchEvery" | "runIn" | "runChatId"]?: (typeof routines.$inferInsert)[K] | undefined }) =>
    Effect.gen(function* () {
      const set = defined(input)
      if (Object.keys(set).length) yield* db.update(routines).set(set).where(eq(routines.id, id))
      return (yield* db.select().from(routines).where(eq(routines.id, id)))[0]
    }).pipe(Effect.orDie),
  removeRoutine: (id: string) => Effect.orDie(db.delete(routines).where(eq(routines.id, id)).pipe(Effect.asVoid)),
  // Enabled, scheduled and due by `at`.
  // Enabled and watching a connector.
  watchingRoutines: () => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), isNotNull(routines.watch)))),
  dueRoutines: (at: number) => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), sql`${routines.nextRunAt} <= ${at}`))),
  dayStartRoutines: () => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), eq(routines.onDayStart, true)))),

  // ---------- routine runs (spec 012) ----------
  addRun: (input: { routineId: string; trigger: RunRow["trigger"]; state: RunRow["state"]; payload?: unknown; label?: string | null; version?: number | null }) =>
    Effect.gen(function* () {
      const row: RunRow = {
        id: crypto.randomUUID(), routineId: input.routineId, trigger: input.trigger, payload: input.payload ?? null, label: input.label ?? null, state: input.state,
        outcome: null, summary: "", report: "", turnId: null, messageId: null, triageTokens: 0, cost: null, held: false, deliveredAt: null, deliveryNote: null, readAt: null,
        createdAt: now(), startedAt: input.state === "running" ? now() : null, endedAt: null, version: input.version ?? null, chatId: null
      }
      yield* db.insert(routineRuns).values(row)
      return row
    }).pipe(Effect.orDie),
  updateRun: (id: string, set: Partial<Omit<RunRow, "id" | "routineId" | "createdAt">>) =>
    Effect.gen(function* () {
      const values = defined(set)
      if (Object.keys(values).length) yield* db.update(routineRuns).set(values).where(eq(routineRuns.id, id))
      return (yield* db.select().from(routineRuns).where(eq(routineRuns.id, id)))[0]
    }).pipe(Effect.orDie),
  routineRun: (id: string) => Effect.orDie(db.select().from(routineRuns).where(eq(routineRuns.id, id)).pipe(Effect.map(first))),
  routineRunsIn: (state: RunRow["state"]) => Effect.orDie(db.select().from(routineRuns).where(eq(routineRuns.state, state)).orderBy(asc(routineRuns.createdAt))),
  // The run going on in a chat (a routine that runs in a picked or a new chat): at most one per routine.
  runningRunInChat: (chatId: string) => Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.chatId, chatId), eq(routineRuns.state, "running"))).pipe(Effect.map(first))),
  runningRun: (routineId: string) => Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "running"))).pipe(Effect.map(first))),
  countQueued: (routineId: string) =>
    Effect.orDie(db.select({ n: sql<number>`count(*)` }).from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "queued"))).pipe(Effect.map((r) => Number(r[0]?.n ?? 0)))),
  // Automatic turns of one agent's routines started since `since` (the hourly cap's count): the turn of each routine run
  // (clientId "routine:<run id>") and of each flow step ("flow:<step id>:<attempt>"), but not of "Run now" runs. Read from
  // the turns, so a restart keeps the count.
  automaticTurnsSince: (agentId: string, since: number) =>
    Effect.orDie(
      db.all<{ n: number }>(sql`SELECT count(*) AS n FROM turns WHERE created_at >= ${since} AND client_id IN (
        SELECT 'routine:' || rr.id FROM routine_runs rr JOIN routines ro ON ro.id = rr.routine_id
          WHERE ro.agent_id = ${agentId} AND rr.trigger <> 'now' AND rr.created_at >= ${since}
        UNION ALL
        SELECT 'flow:' || s.id || ':' || s.attempt FROM routine_run_steps s JOIN routine_runs rr ON rr.id = s.run_id JOIN routines ro ON ro.id = rr.routine_id
          WHERE ro.agent_id = ${agentId} AND rr.trigger <> 'now' AND rr.created_at >= ${since})`)
    ).pipe(Effect.map((r) => Number(r[0]?.n ?? 0))),
  // The last finished run that reached the agent (its report is the next run's "what changed" baseline).
  lastReport: (routineId: string) =>
    Effect.orDie(
      db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "done"), or(isNotNull(routineRuns.turnId), isNotNull(routineRuns.version)), ne(routineRuns.report, "")))
        .orderBy(desc(routineRuns.createdAt)).limit(1).pipe(Effect.map(first))
    ),
  routineRunsOf: (routineId: string, before = Number.MAX_SAFE_INTEGER, limit = 50) =>
    Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), lt(routineRuns.createdAt, before))).orderBy(desc(routineRuns.createdAt)).limit(limit)),
  routineRunsBetween: (from: number, to: number) =>
    Effect.orDie(db.select().from(routineRuns).where(and(gte(routineRuns.createdAt, from), lt(routineRuns.createdAt, to))).orderBy(asc(routineRuns.createdAt))),
  readRoutineRuns: (ids: ReadonlyArray<string>) =>
    Effect.orDie(db.update(routineRuns).set({ readAt: now() }).where(and(inArray(routineRuns.id, [...ids]), isNull(routineRuns.readAt))).pipe(Effect.asVoid)),
  clearRoutineRuns: (routineId: string) => Effect.orDie(db.delete(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "done"))).pipe(Effect.asVoid)),
  // Retention (FR-017): finished runs older than `before` go, except each routine's newest `keep`.
  pruneRoutineRuns: (before: number, keep = 50) =>
    Effect.orDie(
      db.run(sql`DELETE FROM routine_runs WHERE state = 'done' AND created_at < ${before} AND id NOT IN (
        SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY routine_id ORDER BY created_at DESC, id DESC) AS n FROM routine_runs WHERE state = 'done') WHERE n <= ${keep})`).pipe(Effect.asVoid)
    ),
  // ---------- routine flows (spec 013) ----------
  // A new version of a routine's flow, made current. ponytail: read-then-insert, one server owns the database.
  addVersion: (routineId: string, graph: FlowGraph) =>
    Effect.gen(function* () {
      const last = yield* db.select({ n: sql<number>`max(${routineVersions.n})` }).from(routineVersions).where(eq(routineVersions.routineId, routineId))
      const n = Number(last[0]?.n ?? 0) + 1
      yield* db.insert(routineVersions).values({ routineId, n, graph, createdAt: now() })
      yield* db.update(routines).set({ version: n }).where(eq(routines.id, routineId))
      return n
    }).pipe(Effect.orDie),
  versionOf: (routineId: string, n: number) =>
    Effect.orDie(db.select().from(routineVersions).where(and(eq(routineVersions.routineId, routineId), eq(routineVersions.n, n))).pipe(Effect.map((r) => r[0]?.graph))),
  addRunStep: (input: { runId: string; nodeId: string; attempt?: number; input?: string; state?: StepRow["state"] }) =>
    Effect.gen(function* () {
      const row: StepRow = {
        id: crypto.randomUUID(), runId: input.runId, nodeId: input.nodeId, attempt: input.attempt ?? 1, state: input.state ?? "running", branch: null,
        input: input.input ?? "", output: "", outputFile: null, mayHaveWritten: false, error: null, startedAt: now(), endedAt: null
      }
      yield* db.insert(routineRunSteps).values(row)
      return row
    }).pipe(Effect.orDie),
  updateRunStep: (id: string, set: Partial<Omit<StepRow, "id" | "runId" | "nodeId">>) =>
    Effect.gen(function* () {
      const values = defined(set)
      if (Object.keys(values).length) yield* db.update(routineRunSteps).set(values).where(eq(routineRunSteps.id, id))
      return (yield* db.select().from(routineRunSteps).where(eq(routineRunSteps.id, id)))[0]
    }).pipe(Effect.orDie),
  runStepsIn: (state: StepRow["state"]) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.state, state))),
  runStep: (id: string) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.id, id)).pipe(Effect.map(first))),
  stepsOfRun: (runId: string) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.runId, runId)).orderBy(asc(routineRunSteps.startedAt), asc(routineRunSteps.attempt))),
  // Steps the person must settle (a write that may have gone out), across routines.
  uncertainSteps: () => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.state, "uncertain")).orderBy(asc(routineRunSteps.startedAt))),

  messageText: (id: string) => Effect.orDie(db.select({ text: messages.text }).from(messages).where(eq(messages.id, id)).pipe(Effect.map((r) => r[0]?.text))),
  setMessageText: (id: string, text: string) => Effect.orDie(db.update(messages).set({ text }).where(eq(messages.id, id)).pipe(Effect.asVoid))
})

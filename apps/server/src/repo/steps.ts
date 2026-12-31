import type { FileChange } from "@zorel/contracts"
import type { ApprovalOutcome, WorkStep } from "@zorel/contracts/events"
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { agents, approvals, chats, messages, routineRuns, routineRunSteps, routines, steps, tasks, turns } from "../schema"
import { redact } from "#server/lib/observability"
import { now, toStep, toApproval, type NewApproval } from "./shared"
import type { Core } from "./core"

export const STEP_RESULT_CHARS = 4000 // of each step's output kept with the reply (its review after the turn)

export const stepsRepo = ({ db, first, chat, keep }: Core) => ({
  // ---------- steps ----------
  addStep: (input: Omit<WorkStep, "id" | "startedAt" | "durationMs" | "changes" | "output" | "detail"> & { changes?: ReadonlyArray<FileChange>; detail?: string; args?: string }) =>
    Effect.gen(function* () {
      const { args = "", ...rest } = input
      const step: WorkStep = { id: crypto.randomUUID(), startedAt: now(), durationMs: null, output: "", ...rest, detail: input.detail ?? "", changes: input.changes ?? [] }
      // The call's params, kept so a cut turn can be read back as call + result: masked like an approval's args, then clipped.
      const masked = (yield* Effect.promise(() => redact(args))).slice(0, STEP_RESULT_CHARS)
      yield* db.insert(steps).values({ ...step, args: masked, files: JSON.stringify(step.files), changes: JSON.stringify(step.changes) })
      return step
    }).pipe(Effect.orDie),
  // A turn's rows as saved, oldest first (the crash resume reads their kind, status, tool, args and output).
  stepRowsOf: (turnId: string) => Effect.orDie(db.select().from(steps).where(eq(steps.turnId, turnId)).orderBy(asc(steps.startedAt))),
  finishStep: (step: WorkStep, end: { status: WorkStep["status"]; output?: string; changes?: ReadonlyArray<FileChange> }) =>
    Effect.gen(function* () {
      const done: WorkStep = { ...step, status: end.status, output: end.output ?? step.output, changes: end.changes ?? step.changes, durationMs: end.status === "waiting" ? null : now() - step.startedAt }
      yield* db.update(steps).set({ status: done.status, output: done.output, changes: JSON.stringify(done.changes), durationMs: done.durationMs }).where(eq(steps.id, step.id))
      return done
    }).pipe(Effect.orDie),
  // A turn put back in the queue: rows still open (running/waiting) are dropped; the resumed turn redoes those reads.
  dropOpenSteps: (turnId: string) =>
    Effect.orDie(db.delete(steps).where(and(eq(steps.turnId, turnId), inArray(steps.status, ["running", "waiting"]))).pipe(Effect.asVoid)),
  // Commands the agents ran in a chat (terminal panel), oldest first.
  runsOf: (chatId: string, limit = 200) =>
    Effect.orDie(
      db
        .select({ step: steps })
        .from(steps)
        .innerJoin(turns, eq(turns.id, steps.turnId))
        .where(and(eq(turns.chatId, chatId), eq(steps.kind, "run")))
        .orderBy(desc(steps.startedAt))
        .limit(limit)
        .pipe(Effect.map((r) => r.map((x) => toStep(x.step)).reverse()))
    ),
  // The chat's first workspace checkpoint (marks "what this conversation changed" in the file tree).
  firstTree: (chatId: string) =>
    Effect.orDie(
      db.select({ tree: turns.treeBefore }).from(turns).where(and(eq(turns.chatId, chatId), sql`${turns.treeBefore} is not null`)).orderBy(asc(turns.createdAt)).limit(1).pipe(Effect.map((r) => r[0]?.tree ?? null))
    ),
  markReverted: (turnId: string) => Effect.orDie(db.update(messages).set({ revertedAt: now() }).where(eq(messages.turnId, turnId)).pipe(Effect.asVoid)),
  stepsOf: (turnIds: ReadonlyArray<string>) =>
    Effect.orDie(db.select().from(steps).where(inArray(steps.turnId, [...turnIds])).orderBy(asc(steps.startedAt)).pipe(Effect.map((r) => r.map(toStep)))),

  // ---------- approvals ----------
  addApproval: (input: NewApproval) =>
    Effect.gen(function* () {
      // Spec 053: what the asking agent's reviewer said last in this chat, as the server recorded it, goes on the card.
      const [last] = input.agentId
        ? yield* db.select().from(tasks).where(and(eq(tasks.chatId, input.chatId), eq(tasks.kind, "review"), eq(tasks.byAgentId, input.agentId))).orderBy(desc(tasks.createdAt)).limit(1)
        : []
      const review = last ? { by: last.agentId, verdict: last.verdict ?? null, round: last.round, at: last.updatedAt } : undefined
      const [row] = yield* db.insert(approvals).values({ id: crypto.randomUUID(), createdAt: now(), ...input, ...(review && { review }) }).returning()
      return toApproval(row!)
    }).pipe(Effect.orDie),
  // Only closes an open one: returns undefined if already decided or missing.
  // actionHash (spec 047): when given, only a card drawn from that action is closed; any other changes nothing.
  resolveApproval: (id: string, outcome: ApprovalOutcome, reason: string | null, by: "user" | "rule" | "expiry", actionHash?: string) =>
    Effect.orDie(
      db
        .update(approvals)
        .set({ outcome, reason, decidedBy: by, decidedAt: now() })
        .where(and(eq(approvals.id, id), isNull(approvals.outcome), actionHash === undefined ? undefined : eq(approvals.actionHash, actionHash)))
        .returning()
        .pipe(Effect.map((r) => (r[0] ? toApproval(r[0]) : undefined)))
    ),
  // The stored row as is (outcome and who decided included): tests and audits.
  approvalRow: (id: string) => Effect.orDie(db.select().from(approvals).where(eq(approvals.id, id)).pipe(Effect.map((r) => r[0]))),
  // Spec 047: the person's yes no longer matches the action that runs; the stored row ends denied too (by the rule).
  denyApproved: (id: string, reason: string) =>
    Effect.orDie(db.update(approvals).set({ outcome: "denied", reason, decidedBy: "rule" }).where(and(eq(approvals.id, id), inArray(approvals.outcome, ["approved", "always"]))).pipe(Effect.asVoid)),
  // With who started each turn (spec 030): in a shared channel only that person decides.
  openApprovals: (chatId?: string) =>
    Effect.orDie(
      db
        .select({ a: approvals, personId: turns.personId, ranIn: routineRuns.chatId, ownChat: routines.chatId, creator: chats.ownerId })
        .from(approvals)
        .leftJoin(turns, eq(turns.id, approvals.turnId))
        .leftJoin(routineRunSteps, eq(routineRunSteps.id, approvals.runStepId))
        .leftJoin(routineRuns, eq(routineRuns.id, routineRunSteps.runId))
        .leftJoin(routines, eq(routines.id, routineRuns.routineId))
        .leftJoin(chats, eq(chats.id, routines.chatId))
        .where(chatId ? and(isNull(approvals.outcome), eq(approvals.chatId, chatId)) : isNull(approvals.outcome))
        .orderBy(asc(approvals.createdAt))
        .pipe(Effect.map((r) => r.map(({ a, personId, ranIn, ownChat, creator }) => ({ ...toApproval(a), personId: personId ?? (ranIn && ranIn !== ownChat ? creator : null) }))))
    ),
  // The last requests answered (or left to expire) in a chat's turns, oldest first. A question's answer is in its step.
  // shortcut: the last 100, each text cut at 2,000 characters; send them with their page of messages when chats need more.
  decidedApprovals: (chatId: string) =>
    Effect.orDie(
      db
        .select()
        .from(approvals)
        .where(and(eq(approvals.chatId, chatId), isNotNull(approvals.turnId), isNotNull(approvals.decidedAt), ne(approvals.kind, "question")))
        .orderBy(desc(approvals.decidedAt))
        .limit(100)
        .pipe(Effect.map((rows) => rows.reverse().map((r) => ({ approval: { ...toApproval(r), args: r.args.slice(0, 2000) }, outcome: r.outcome!, reason: r.reason, at: r.decidedAt!, personId: r.decidedByPerson }))))
    ),
  setApprovalDecider: (id: string, personId: string) => Effect.orDie(db.update(approvals).set({ decidedByPerson: personId }).where(eq(approvals.id, id)).pipe(Effect.asVoid)),
  // The cards that ended unanswered since `since` (the Pendências keep them a day: "Expired at 14:05, nothing was done").
  expiredApprovals: (since: number) =>
    Effect.orDie(
      db
        .select()
        .from(approvals)
        .where(and(eq(approvals.outcome, "expired"), gte(approvals.decidedAt, since)))
        .orderBy(desc(approvals.decidedAt))
        .pipe(Effect.map((r) => r.map(toApproval)))
    ),

  // The most expensive finished turns since `since`, with their chat.
  topTurns: (since: number, limit = 10) =>
    Effect.orDie(
      db
        .select({
          turnId: turns.id, chatId: turns.chatId, chatTitle: chats.title, agentId: turns.agentId, model: turns.model, accountId: turns.accountId,
          inputTokens: turns.inputTokens, outputTokens: turns.outputTokens, cost: turns.cost, at: turns.createdAt
        })
        .from(turns)
        .innerJoin(chats, eq(chats.id, turns.chatId))
        .where(and(gt(turns.createdAt, since), sql`${turns.cost} > 0`))
        .orderBy(desc(turns.cost))
        .limit(limit)
    ),

  // Messages per chat (Storage).
  messageCounts: () =>
    Effect.orDie(
      db
        .select({ chatId: messages.chatId, n: sql<number>`count(*)` })
        .from(messages)
        .groupBy(messages.chatId)
        .pipe(Effect.map((rows) => new Map(rows.map((r) => [r.chatId, Number(r.n)]))))
    )
})

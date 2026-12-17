import { and, asc, desc, eq, gt, inArray, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { auditEvents, chats, preferences, turns } from "../schema"
import type { Core } from "./core"

export const auditRepo = ({ db, first, project, agent }: Core) => ({
  // ---------- audit log ----------
  addAudit: (row: typeof auditEvents.$inferInsert) => Effect.orDie(db.insert(auditEvents).values(row)),
  // Newest first; within the same millisecond, the last inserted first. Narrowed by action prefixes (a kind of
  // change), words (in the target, the action or the changes) and a span of time; one page plus the total.
  auditLog: (f: { prefixes?: ReadonlyArray<string> | undefined; q?: string | undefined; from?: number | undefined; to?: number | undefined; limit: number; offset: number }) => {
    const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const where = and(
      f.prefixes?.length ? or(...f.prefixes.map((p) => sql`${auditEvents.action} like ${`${p}.%`}`)) : undefined,
      f.q
        ? or(sql`${auditEvents.targetName} like ${like(f.q)} escape '\\'`, sql`${auditEvents.action} like ${like(f.q)} escape '\\'`, sql`${auditEvents.changes} like ${like(f.q)} escape '\\'`)
        : undefined,
      f.from !== undefined ? sql`${auditEvents.at} >= ${f.from}` : undefined,
      f.to !== undefined ? sql`${auditEvents.at} < ${f.to}` : undefined
    )
    return Effect.orDie(
      Effect.all({
        rows: db.select().from(auditEvents).where(where).orderBy(desc(auditEvents.at), sql`rowid desc`).limit(f.limit).offset(f.offset),
        total: db.select({ n: sql<number>`count(*)` }).from(auditEvents).where(where).pipe(Effect.map((r) => Number(r[0]?.n ?? 0)))
      })
    )
  },

  // ---------- preferences ----------
  preference: (key: string) => Effect.orDie(db.select().from(preferences).where(eq(preferences.key, key)).pipe(Effect.map((r) => r[0]?.value))),
  setPreference: (key: string, value: string) =>
    Effect.orDie(db.insert(preferences).values({ key, value }).onConflictDoUpdate({ target: preferences.key, set: { value } }).pipe(Effect.asVoid)),

  // ---------- usage ----------
  // Finished turns since `since`, summed per day (of a reader `offset` minutes ahead of UTC), project, agent, model and account.
  // ponytail: one offset for the whole range, so a reply near midnight before a clock change can land a day off.
  usage: (since: number, offset = 0) => {
    const day = sql<number>`((${turns.createdAt} + cast(${offset * 60_000} as integer)) / 86400000) * 86400000`
    return Effect.orDie(
      db
        .select({
          day,
          projectId: chats.projectId,
          agentId: turns.agentId,
          model: turns.model,
          accountId: turns.accountId,
          turns: sql<number>`count(*)`,
          inputTokens: sql<number>`sum(${turns.inputTokens})`,
          outputTokens: sql<number>`sum(${turns.outputTokens})`,
          cachedTokens: sql<number>`sum(${turns.cachedTokens})`,
          durationMs: sql<number>`coalesce(sum(${turns.endedAt} - ${turns.startedAt}), 0)`,
          cost: sql<number | null>`sum(${turns.cost})`
        })
        .from(turns)
        .innerJoin(chats, eq(chats.id, turns.chatId))
        .where(and(gt(turns.createdAt, since), inArray(turns.state, ["completed", "failed", "interrupted"])))
        .groupBy(day, chats.projectId, turns.agentId, turns.model, turns.accountId)
        .orderBy(asc(day))
    )
  }
})

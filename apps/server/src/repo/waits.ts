import { and, asc, desc, eq } from "drizzle-orm"
import { Effect } from "effect"
import { turns, waits } from "../schema"
import type { Core } from "./core"
import { now } from "./shared"

export type WaitRow = typeof waits.$inferSelect
/** How many of a chat's the screen reads, the newest first kept. */
const WAITS_SHOWN = 200

// Long work left running (spec 063).
export const waitsRepo = ({ db, first }: Core) => ({
  addWait: (input: Pick<WaitRow, "id" | "chatId" | "agentId" | "turnId" | "command" | "cwd" | "why" | "limitMs" | "until">) =>
    Effect.orDie(db.insert(waits).values({ ...input, state: "running", startedAt: now() }).returning().pipe(Effect.map((r) => r[0]!))),
  wait: (id: string) => Effect.orDie(db.select().from(waits).where(eq(waits.id, id)).pipe(Effect.map(first))),
  // Ends it once: undefined when it had already ended, or went with its chat.
  endWait: (id: string, end: Pick<WaitRow, "state" | "exitCode"> & { readonly called?: boolean }) =>
    Effect.orDie(db.update(waits).set({ ...end, endedAt: now() }).where(and(eq(waits.id, id), eq(waits.state, "running"))).returning().pipe(Effect.map(first))),
  setWaitCalled: (id: string) => Effect.orDie(db.update(waits).set({ called: true }).where(eq(waits.id, id)).pipe(Effect.asVoid)),
  // Those whose agent has not been called back yet, running or ended: of a chat, or all.
  openWaits: (chatId?: string) => Effect.orDie(db.select().from(waits).where(and(eq(waits.called, false), chatId === undefined ? undefined : eq(waits.chatId, chatId))).orderBy(asc(waits.startedAt))),
  waitTurn: (id: string) => Effect.orDie(db.select({ id: turns.id }).from(turns).where(eq(turns.waitId, id)).limit(1).pipe(Effect.map(first))),
  waitsOf: (chatId: string) => Effect.orDie(db.select().from(waits).where(eq(waits.chatId, chatId)).orderBy(desc(waits.startedAt)).limit(WAITS_SHOWN).pipe(Effect.map((r) => r.reverse())))
})

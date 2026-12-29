import { and, asc, eq } from "drizzle-orm"
import { Effect } from "effect"
import { programs } from "../schema"
import type { Core } from "./core"

export type ProgramRow = typeof programs.$inferSelect

export const programsRepo = ({ db, first }: Core) => ({
  programsOf: (personId: string) => Effect.orDie(db.select().from(programs).where(eq(programs.personId, personId)).orderBy(asc(programs.createdAt))),
  program: (id: string) => Effect.orDie(db.select().from(programs).where(eq(programs.id, id)).pipe(Effect.map(first))),
  programByHash: (hash: string) => Effect.orDie(db.select().from(programs).where(eq(programs.tokenHash, hash)).pipe(Effect.map(first))),
  addProgram: (row: ProgramRow) => Effect.orDie(db.insert(programs).values(row).pipe(Effect.asVoid)),
  touchProgram: (id: string, at: number) => Effect.orDie(db.update(programs).set({ lastUsedAt: at }).where(eq(programs.id, id)).pipe(Effect.asVoid)),
  /** The row it deleted, or undefined: only its own person revokes it. */
  removeProgram: (id: string, personId: string) => Effect.orDie(db.delete(programs).where(and(eq(programs.id, id), eq(programs.personId, personId))).returning().pipe(Effect.map(first)))
})

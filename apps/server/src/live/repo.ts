// The live section of the store (spec 045): a room's saved Yjs state, as small update rows folded into one state row.
// Merged into the repository by db.ts like every other section; no access decision is made here.
import { and, asc, eq, lte } from "drizzle-orm"
import { Effect } from "effect"
import type { Core } from "../repo/core.ts"
import { liveState, liveUpdates } from "../schema.ts"

export const liveRepo = ({ db }: Pick<Core, "db">) => ({
  liveLoad: (artifactId: string) =>
    Effect.orDie(
      Effect.gen(function* () {
        const state = (yield* db.select().from(liveState).where(eq(liveState.artifactId, artifactId)))[0]
        const updates = yield* db.select().from(liveUpdates).where(eq(liveUpdates.artifactId, artifactId)).orderBy(asc(liveUpdates.id))
        return {
          state: state ? new Uint8Array(state.state) : undefined,
          updates: updates.map((u) => ({ id: u.id, update: new Uint8Array(u.update) }))
        }
      })
    ),
  /** The id of the row (updates are applied in id order). */
  liveAppend: (artifactId: string, update: Uint8Array, at: number) =>
    Effect.orDie(
      db
        .insert(liveUpdates)
        .values({ artifactId, update: Buffer.from(update), createdAt: at })
        .returning({ id: liveUpdates.id })
        .pipe(Effect.map((rows) => rows[0]!.id))
    ),
  /** The state replaces the rows up to `upTo`, together: a half-folded room would lose or repeat updates. */
  liveCompact: (artifactId: string, state: Uint8Array, upTo: number, at: number) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx
            .insert(liveState)
            .values({ artifactId, state: Buffer.from(state), updatedAt: at })
            .onConflictDoUpdate({ target: liveState.artifactId, set: { state: Buffer.from(state), updatedAt: at } })
          yield* tx.delete(liveUpdates).where(and(eq(liveUpdates.artifactId, artifactId), lte(liveUpdates.id, upTo)))
        })
      )
    )
})

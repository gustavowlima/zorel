// Card previews are computed when a version is written, so artifacts saved before a format change keep the old one. This
// recomputes them once per EXCERPT_FORMAT (bump it when `excerptOf` changes what it gives), in the background at start.
// It writes the excerpt column only: no new version and no updatedAt, so the list keeps its order.
import type { EditableKind } from "@zorel/contracts/artifacts"
import { Effect, PubSub } from "effect"
import * as Y from "yjs"
import type { Repository } from "../db.ts"
import { changes } from "../changes.ts"
import { excerptOf } from "./excerpt.ts"
import { KIND_ADAPTERS } from "./kinds/index.ts"

/** The format of the excerpts the server writes now. Stored as a preference; a lower stored value runs the backfill again. */
export const EXCERPT_FORMAT = 2
const KEY = "artifacts.excerptFormat"
const SYSTEM = { type: "person", id: "excerpt-backfill" } as const

export interface BackfillDeps {
  readonly store: Repository
  /** The bytes of an artifact's current saved version (used when it was never opened live). */
  readonly versionBytes: (id: string) => Effect.Effect<Uint8Array, unknown>
}

/** The artifact's current state as a Y.Doc: the live rows when there are any, else its latest saved version, else the empty start. */
const docOf = (d: BackfillDeps, id: string, kind: EditableKind, currentVersion: number) =>
  Effect.gen(function* () {
    const doc = new Y.Doc()
    const saved = yield* d.store.liveLoad(id)
    if (saved.state || saved.updates.length > 0) {
      if (saved.state) Y.applyUpdate(doc, saved.state)
      for (const row of saved.updates) Y.applyUpdate(doc, row.update)
    } else if (currentVersion > 0) yield* KIND_ADAPTERS[kind].fromSnapshot(doc, yield* d.versionBytes(id), SYSTEM)
    else Y.applyUpdate(doc, KIND_ADAPTERS[kind].empty())
    return doc
  })

/** Returns how many excerpts changed. Runs nothing when the stored format is already current. */
export const backfillExcerpts = (d: BackfillDeps): Effect.Effect<number> =>
  Effect.gen(function* () {
    if (Number((yield* d.store.preference(KEY)) ?? 0) >= EXCERPT_FORMAT) return 0
    let changed = 0
    for (const row of yield* d.store.ownEditableRows()) {
      const kind = row.kind as EditableKind
      const one = Effect.gen(function* () {
        const doc = yield* docOf(d, row.id, kind, row.currentVersion)
        const excerpt = yield* excerptOf(kind, KIND_ADAPTERS[kind].toSnapshot(doc), doc)
        if (excerpt === row.excerpt) return
        yield* d.store.setExcerpt(row.id, excerpt)
        changed++
      })
      yield* one.pipe(Effect.catchCause((cause) => Effect.logWarning(`excerpt backfill: skipped ${row.id}`, cause)))
    }
    yield* d.store.setPreference(KEY, String(EXCERPT_FORMAT))
    if (changed > 0) yield* PubSub.publish(changes, { list: "artifacts" })
    return changed
  })

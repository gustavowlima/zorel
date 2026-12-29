// Moving saved versions between backends (spec 044 External S3): one version at a time, copy then verify sha256, then
// flip the row's `storage`, and only then delete the source object. A failure stops the job: the version it was on
// still points at its old backend, whose object is untouched, and the versions already flipped stay on the new one.
import { Effect } from "effect"
import type { Backends, BlobError, Storage } from "./blob-store/blob-store"
import { streamOf } from "./blob-store/blob-store"
import { MAX_ARTIFACT_BYTES } from "./deps"
import type { Repository } from "../db"

export interface MigrationResult { readonly moved: number; readonly failed: { readonly reason: string } | null }

const reason = (e: BlobError) => (e._tag === "BlobIo" ? `io:${e.message}` : e._tag)

/** Moves every version not on `target`; returns how many moved and why it stopped, if it did. */
export const migrateVersions = (d: { readonly store: Repository; readonly blobs: Backends }, target: Storage): Effect.Effect<MigrationResult> =>
  Effect.gen(function* () {
    let moved = 0
    for (;;) {
      const batch = yield* d.store.versionsNotIn(target, 25)
      if (batch.length === 0) return { moved, failed: null }
      for (const v of batch) {
        const copy = Effect.gen(function* () {
          const source = d.blobs.of(v.storage)
          const dest = d.blobs.of(target)
          const body = yield* source.get(v.blobKey)
          // put checks the size and the sha256 the row holds: a copy that differs is refused and deleted.
          yield* dest.put(v.blobKey, streamOf(body.body), { maxBytes: MAX_ARTIFACT_BYTES, size: v.size, sha256: v.sha256 })
        })
        const done = yield* Effect.result(copy)
        if (done._tag === "Failure") {
          if (!(yield* d.store.artifactVersion(v.artifactId, v.n))) continue // dropped meanwhile: nothing left to move
          return { moved, failed: { reason: reason(done.failure) } }
        }
        yield* d.store.setVersionStorage(v.artifactId, v.n, target)
        yield* Effect.ignore(d.blobs.of(v.storage).delete(v.blobKey)) // a leftover is the reconciler's
        moved++
      }
    }
  })

// The reconciler (spec 044 "Write order and cleanup"): objects with no version row (a crash between the object and the
// row) are removed once older than a grace period; trashed artifacts Zorel owns are purged after retention. It also
// reports rows whose object is missing. Never deletes anything younger than the grace period.
import { Effect } from "effect"
import type { Repository } from "../db.ts"
import { type Backends, type Storage } from "./blob-store/blob-store.ts"
import { WORKSPACE_KEY } from "./deps.ts"

export const GRACE_MS = 24 * 3_600_000
export const TRASH_RETENTION_MS = 7 * 24 * 3_600_000
const STORAGES: ReadonlyArray<Storage> = ["disk", "s3"]

export interface Report {
  /** Objects with no row (removed when old enough, unless this was a dry run). */
  readonly orphans: ReadonlyArray<{ readonly storage: Storage; readonly key: string; readonly removed: boolean }>
  /** Rows whose object is not there: needs a person, nothing is changed. */
  readonly missing: ReadonlyArray<{ readonly artifactId: string; readonly n: number; readonly storage: Storage }>
  /** Configured backends that could not be listed (unreachable). */
  readonly unavailable: ReadonlyArray<Storage>
  readonly purged: number
}

export interface ReconcileOptions { readonly graceMs?: number; readonly retentionMs?: number; readonly dryRun?: boolean; readonly now?: number }

export const reconcile = (d: { readonly store: Repository; readonly blobs: Backends }, o: ReconcileOptions = {}): Effect.Effect<Report> =>
  Effect.gen(function* () {
    const now = o.now ?? Date.now()
    const grace = o.graceMs ?? GRACE_MS
    let purged = 0
    if (!o.dryRun) {
      for (const row of yield* d.store.ownTrashedBefore(now - (o.retentionMs ?? TRASH_RETENTION_MS))) {
        for (const v of yield* d.store.artifactVersions(row.id)) yield* Effect.ignore(d.blobs.of(v.storage).delete(v.blobKey))
        yield* d.store.deleteArtifact(row.id)
        purged++
      }
    }
    const rows = yield* d.store.allArtifactVersions()
    const orphans: Report["orphans"][number][] = []
    const missing: Report["missing"][number][] = []
    const unavailable: Storage[] = []
    for (const storage of STORAGES.filter(d.blobs.configured)) {
      const store = d.blobs.of(storage)
      const listed = yield* Effect.result(store.list(WORKSPACE_KEY))
      if (listed._tag === "Failure") {
        unavailable.push(storage)
        continue
      }
      const have = new Set(listed.success)
      const wanted = rows.filter((r) => r.storage === storage)
      const known = new Set(wanted.map((r) => r.blobKey))
      for (const r of wanted) if (!have.has(r.blobKey)) missing.push({ artifactId: r.artifactId, n: r.n, storage })
      for (const key of have) {
        if (known.has(key)) continue
        const info = yield* Effect.result(store.head(key))
        if (info._tag === "Failure" || now - info.success.modifiedAt < grace) continue
        if (!o.dryRun) yield* Effect.ignore(store.delete(key))
        orphans.push({ storage, key, removed: !o.dryRun })
      }
    }
    // A row that vanished from the listing of a store that was unavailable is not "missing": nothing was compared.
    return { orphans, missing: missing.filter((m) => !unavailable.includes(m.storage)), unavailable, purged }
  })

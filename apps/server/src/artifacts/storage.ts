// The storage manager (spec 044 External S3): which backend is active, the admin's S3 settings, test / activate, the
// migration job and the reconciler's schedule. Settings (no secret) are one preference; the credentials are one
// secret in `Secrets`, never in the database, a log, an audit entry or an error to a client.
import { Cause, Context, Data, Duration, Effect, Layer, Option, Schema, type Scope } from "effect"
import { Store, type Repository } from "../db.ts"
import { ARTIFACTS_S3_KEY, Secrets, type SecretStore } from "../secrets.ts"
import { type Backends, BlobIo, BlobStore, type BlobStoreShape, type Storage } from "./blob-store/blob-store.ts"
import { s3BlobStore } from "./blob-store/s3.ts"
import { migrateVersions } from "./migration.ts"
import { reconcile, type Report } from "./reconciler.ts"

/** A request the admin can fix; `message` is a short, safe sentence written in this file (the only text a client hears). */
export class StorageInvalid extends Data.TaggedError("StorageInvalid")<{ readonly message: string }> {}

export interface S3Input { readonly endpoint: string; readonly bucket: string; readonly region?: string | undefined; readonly accessKeyId: string; readonly secretAccessKey: string }
type Tested = "untested" | "tested" | "failed"
type MigrationState = "idle" | "running" | "failed" | "done"
interface Persisted {
  active: Storage
  s3: { endpoint: string; bucket: string; region: string; tested: Tested } | null
  migration: { state: MigrationState; target: Storage | null; moved: number; reason: string | null }
  publicLinks: boolean
}
/** What the admin sees: never a credential. */
export interface StorageStatus {
  readonly active: Storage
  readonly s3: { readonly endpoint: string; readonly bucket: string; readonly region: string; readonly state: Tested } | null
  readonly migration: Persisted["migration"]
  readonly publicLinks: boolean
}

export interface StorageShape {
  readonly backends: Backends
  readonly status: () => Effect.Effect<StorageStatus>
  readonly configureS3: (input: S3Input) => Effect.Effect<StorageStatus, StorageInvalid>
  readonly testS3: () => Effect.Effect<StorageStatus, StorageInvalid>
  readonly activate: (target: Storage) => Effect.Effect<StorageStatus, StorageInvalid>
  /** The listing-vs-database report for admins; `dryRun` changes nothing. */
  readonly report: (dryRun: boolean) => Effect.Effect<Report>
  readonly setPublicLinks: (on: boolean) => Effect.Effect<StorageStatus>
  readonly publicLinks: () => boolean
}
export class ArtifactStorage extends Context.Service<ArtifactStorage, StorageShape>()("ArtifactStorage") {}

const KEY = "artifacts.storage"
const DEFAULT: Persisted = { active: "disk", s3: null, migration: { state: "idle", target: null, moved: 0, reason: null }, publicLinks: false }
const unavailable: BlobStoreShape = (() => {
  const no = Effect.fail(new BlobIo({ message: "not_configured" }))
  return { put: () => no, get: () => no, head: () => no, delete: () => no, list: () => no }
})()

const parseEndpoint = (raw: string) => {
  if (!URL.canParse(raw)) return undefined
  const u = new URL(raw)
  return u.protocol === "http:" || u.protocol === "https:" ? u.origin + u.pathname.replace(/\/+$/, "") : undefined
}
const S3Credentials = Schema.Struct({ accessKeyId: Schema.String, secretAccessKey: Schema.String })
const decodeCredentials = Schema.decodeUnknownOption(S3Credentials)
const parseJson = Option.liftThrowable((raw: string): unknown => JSON.parse(raw))
/** The stored credentials, or undefined when there are none or they are not readable (then S3 counts as not configured). */
const credentials = (secrets: SecretStore) => Option.getOrUndefined(Option.flatMap(Option.flatMap(Option.fromNullishOr(secrets.get(ARTIFACTS_S3_KEY)), parseJson), decodeCredentials))

export interface StorageDeps { readonly store: Repository; readonly secrets: SecretStore; readonly disk: BlobStoreShape }

export const makeStorage = (d: StorageDeps): Effect.Effect<StorageShape & { readonly reconcileNow: Effect.Effect<Report> }, never, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope // the migration job lives as long as the manager, not as long as the request that started it
    const saved = yield* d.store.preference(KEY)
    let state: Persisted = { ...DEFAULT, ...(saved ? (JSON.parse(saved) as Partial<Persisted>) : {}) }
    // A restart in the middle of a job: it did not finish, and a person starts it again by activating.
    if (state.migration.state === "running") state = { ...state, migration: { ...state.migration, state: "failed", reason: "interrupted" } }

    let s3: BlobStoreShape | undefined
    const build = () => {
      const c = credentials(d.secrets)
      s3 = state.s3 && c ? s3BlobStore({ endpoint: state.s3.endpoint, bucket: state.s3.bucket, region: state.s3.region, ...c }) : undefined
    }
    build()
    const save = Effect.flatMap(Effect.sync(() => JSON.stringify(state)), (v) => d.store.setPreference(KEY, v))
    const set = (next: Partial<Persisted>) => Effect.suspend(() => {
        state = { ...state, ...next }
        return save
      })
    const backends: Backends = { active: () => state.active, of: (s) => (s === "disk" ? d.disk : (s3 ?? unavailable)), configured: (s) => s === "disk" || s3 !== undefined }

    // Who did what, never the endpoint's credentials: the audit entry names the action and the backend only.
    const audit = (action: string, after: string) =>
      Effect.ignore(d.store.addAudit({ id: crypto.randomUUID(), at: Date.now(), action, actorType: "user", actorId: "admin", targetType: "artifact_storage", targetId: "artifacts", targetName: "", outcome: "success", reason: null, changes: [{ field: "storage", before: null, after }] }))

    const status = (): Effect.Effect<StorageStatus> =>
      Effect.succeed({ active: state.active, s3: state.s3 && { endpoint: state.s3.endpoint, bucket: state.s3.bucket, region: state.s3.region, state: state.s3.tested }, migration: state.migration, publicLinks: state.publicLinks })

    const migrate = (target: Storage) =>
      Effect.gen(function* () {
        const r = yield* migrateVersions({ store: d.store, blobs: backends }, target)
        yield* set({ migration: { state: r.failed ? "failed" : "done", target, moved: r.moved, reason: r.failed?.reason ?? null } })
        yield* audit("artifact.storage_migrated", `${target}:${r.failed ? "failed" : "done"}`)
      }).pipe(
        // Nobody waits for it: one that breaks says so, or it would count as running until a restart.
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.andThen(Effect.logError("artifact migration broke", Cause.pretty(cause)), set({ migration: { ...state.migration, state: "failed", reason: "unexpected" } }))
        )
      )

    const reconcileNow = reconcile({ store: d.store, blobs: backends })

    return {
      backends,
      status,
      reconcileNow,
      publicLinks: () => state.publicLinks,
      setPublicLinks: (on) => set({ publicLinks: on }).pipe(Effect.andThen(audit("artifact.public_links_changed", on ? "on" : "off")), Effect.andThen(status())),
      configureS3: (input) =>
        Effect.gen(function* () {
          const endpoint = parseEndpoint(input.endpoint.trim())
          if (!endpoint || !input.bucket.trim() || !input.accessKeyId.trim() || !input.secretAccessKey) return yield* Effect.fail(new StorageInvalid({ message: "endpoint, bucket and credentials are required" }))
          if (state.active === "s3" || state.migration.state === "running") return yield* Effect.fail(new StorageInvalid({ message: "switch back to disk before changing the S3 settings" }))
          yield* d.secrets.set(ARTIFACTS_S3_KEY, JSON.stringify({ accessKeyId: input.accessKeyId.trim(), secretAccessKey: input.secretAccessKey }))
          yield* set({ s3: { endpoint, bucket: input.bucket.trim(), region: input.region?.trim() || "us-east-1", tested: "untested" } })
          build()
          yield* audit("artifact.storage_configured", "s3")
          return yield* status()
        }).pipe(Effect.uninterruptible), // the credentials and the settings they belong to, both
      testS3: () =>
        Effect.gen(function* () {
          if (!s3 || !state.s3) return yield* Effect.fail(new StorageInvalid({ message: "S3 is not configured" }))
          const probe = `probe/${crypto.randomUUID()}`
          const bytes = new TextEncoder().encode("zorel")
          // A put, a read and a delete: the three things the artifacts do.
          const check = Effect.gen(function* () {
            yield* s3!.put(probe, bytes, { maxBytes: 16, size: bytes.byteLength })
            yield* s3!.head(probe)
            yield* s3!.delete(probe)
          })
          const ok = (yield* Effect.result(check))._tag === "Success"
          yield* set({ s3: { ...state.s3, tested: ok ? "tested" : "failed" } })
          return yield* status()
        }),
      activate: (target) =>
        Effect.gen(function* () {
          if (state.migration.state === "running") return yield* Effect.fail(new StorageInvalid({ message: "a migration is running" }))
          if (target === "s3" && state.s3?.tested !== "tested") return yield* Effect.fail(new StorageInvalid({ message: "test the S3 settings first" }))
          // New versions go to the target at once; the older ones move in the background, one at a time.
          yield* set({ active: target, migration: { state: "running", target, moved: 0, reason: null } })
          yield* audit("artifact.storage_activated", target)
          yield* Effect.forkIn(Effect.interruptible(migrate(target)), scope)
          return yield* status()
        }).pipe(Effect.uninterruptible), // left between the two, it would say "running" with no job
      report: (dryRun) => reconcile({ store: d.store, blobs: backends }, { dryRun })
    }
  })

/** The real thing: disk under <dataDir>/artifacts (BlobStore), the server's secrets and store; the reconciler runs once
 *  a few minutes after start and then every six hours. */
export const ArtifactStorageLive = Layer.effect(
  ArtifactStorage,
  Effect.gen(function* () {
    const store = yield* Store
    // Without the server's Secrets (a test, a bare layer) the credentials live in memory only.
    const kept = new Map<string, string>()
    const secrets: SecretStore = Option.getOrElse(yield* Effect.serviceOption(Secrets), () => ({ get: (n: string) => kept.get(n), fromEnv: () => false, names: () => [...kept.keys()], set: (n: string, v: string) => Effect.sync(() => void (v ? kept.set(n, v) : kept.delete(n))) }))
    const disk = yield* BlobStore
    const m = yield* makeStorage({ store, secrets, disk })
    // ponytail: a plain loop; a missed run only delays cleanup. A run that fails is logged and the next one still happens.
    const sweep = m.reconcileNow.pipe(Effect.catchCause((cause) => Effect.logError("artifact reconciler failed", Cause.pretty(cause))), Effect.andThen(Effect.sleep(Duration.hours(6))))
    yield* Effect.forkScoped(Effect.sleep(Duration.minutes(5)).pipe(Effect.andThen(Effect.forever(sweep))))
    return m
  })
)

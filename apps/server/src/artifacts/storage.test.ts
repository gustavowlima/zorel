// Backend switching (spec 044 External S3): settings, test, activate, the migration (also when it fails midway) and the
// reconciler, over a real in-memory store, a real disk store and the S3 fake.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Fiber, Layer, Scope } from "effect"
import { People } from "#server/access/access"
import { Store } from "../db"
import { ARTIFACTS_S3_KEY } from "../secrets"
import { buildArtifactService } from "./artifact-service"
import { diskBlobStore } from "./blob-store/disk"
import { startS3Fake, type S3Fake } from "./blob-store/s3-fake"
import { reconcile } from "./reconciler"
import { makeStorage } from "./storage"
import type { Principal } from "./service"

const root = mkdtempSync(join(tmpdir(), "zorel-storage-"))
const scope = Scope.makeUnsafe()
const ana: Principal = { type: "person", id: "ana", role: "member" }
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const bytes = (s: string) => new TextEncoder().encode(s)
const text = async (b: BodyInit) => new Response(b).text()

let fake!: S3Fake
let store!: typeof Store.Service
let disk!: ReturnType<typeof diskBlobStore>
let storage!: Awaited<ReturnType<typeof boot>>
const kept = new Map<string, string>()
const boot = () => run(makeStorage({ store, disk, secrets: { get: (n) => kept.get(n), fromEnv: () => false, names: () => [...kept.keys()], set: (n, v) => Effect.sync(() => void (v ? kept.set(n, v) : kept.delete(n))) } }).pipe(Effect.provideService(Scope.Scope, scope)))
let svc!: ReturnType<typeof buildArtifactService>

beforeAll(async () => {
  fake = startS3Fake()
  mkdirSync(join(root, "artifacts"), { recursive: true })
  disk = diskBlobStore(join(root, "artifacts"))
  store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  storage = await boot()
  svc = buildArtifactService({ store, blobs: storage.backends, dataDir: root, chatRoot: () => Effect.succeed(undefined) })
})
afterAll(async () => {
  fake.stop()
  rmSync(root, { recursive: true, force: true })
  await Effect.runPromise(Scope.close(scope, Exit.void))
})

const settings = (over: Partial<{ endpoint: string; bucket: string }> = {}) => ({ endpoint: fake.endpoint, bucket: fake.bucket, accessKeyId: "AKIDEXAMPLE", secretAccessKey: "very-secret-value", ...over })
const idle = async () => {
  for (let i = 0; i < 300 && (await run(storage.status())).migration.state === "running"; i++) await Bun.sleep(20)
  return (await run(storage.status())).migration
}
const write = async (id: string, body: string) => run(svc.writer.writeVersion(ana, id, { bytes: bytes(body), contentType: "text/markdown", author: { type: "person", id: "ana" } }))
const read = async (id: string, n?: number) => text(await run(Effect.flatMap(svc.reader.open(ana, id, n), (o) => o.body())))

test("settings are checked, tested, and refused for activation until the test passes; no secret is stored or shown", async () => {
  const bad = await Effect.runPromise(Effect.flip(storage.configureS3(settings({ endpoint: "ftp://x" }))))
  expect(bad._tag).toBe("StorageInvalid")
  await run(storage.configureS3(settings({ bucket: "no-such-bucket" })))
  expect((await run(storage.status())).s3?.state).toBe("untested")
  expect((await Effect.runPromise(Effect.flip(storage.activate("s3"))))._tag).toBe("StorageInvalid")
  expect((await run(storage.testS3())).s3?.state).toBe("failed")
  await run(storage.configureS3(settings()))
  expect((await run(storage.testS3())).s3?.state).toBe("tested")
  const shown = JSON.stringify(await run(storage.status()))
  expect(shown).not.toContain("very-secret-value")
  expect(shown).not.toContain("AKIDEXAMPLE")
  expect(await run(store.preference("artifacts.storage"))).not.toContain("very-secret-value")
  expect(kept.get(ARTIFACTS_S3_KEY)).toContain("very-secret-value")
  expect(JSON.stringify(await run(store.auditLog({ limit: 50, offset: 0 })))).not.toContain("very-secret-value")
})

test("a migration failing midway leaves the unmoved versions on the old backend, readable; running it again finishes", async () => {
  const a = await run(svc.writer.create(ana, { kind: "document", title: "Plano" }))
  for (const t of ["um", "dois", "tres"]) await write(a.id, t)
  const keyOf = async (n: number) => (await run(store.artifactVersion(a.id, n)))!.blobKey
  const [second, third] = [await keyOf(2), await keyOf(3)]
  fake.failPut = (key) => key === second
  await run(storage.activate("s3"))
  const failed = await idle()
  expect(failed.state).toBe("failed")
  expect(failed.moved).toBe(1)
  const where = (await run(store.artifactVersions(a.id))).map((v) => [v.n, v.storage]).sort()
  expect(where).toEqual([[1, "s3"], [2, "disk"], [3, "disk"]])
  expect(await read(a.id, 1)).toBe("um")
  expect(await read(a.id, 2)).toBe("dois") // still served from disk
  expect(await read(a.id, 3)).toBe("tres")
  expect([...(await Effect.runPromise(disk.list("w")))].sort()).toEqual([second, third].sort())

  fake.failPut = () => false
  await run(storage.activate("s3"))
  expect((await idle()).state).toBe("done")
  expect((await run(store.artifactVersions(a.id))).every((v) => v.storage === "s3")).toBe(true)
  expect(await read(a.id, 2)).toBe("dois")
  expect(await Effect.runPromise(disk.list("w"))).toEqual([])
  await write(a.id, "quatro") // new versions go to the active backend
  expect((await run(store.artifactVersion(a.id, 4)))?.storage).toBe("s3")
  expect([...fake.objects.keys()].sort()).toEqual((await Promise.all([1, 2, 3, 4].map(keyOf))).sort())
})

test("moving back to disk copies everything and keeps the hashes", async () => {
  const a = (await run(svc.reader.list(ana, {})))[0]!
  const before = (await run(store.artifactVersions(a.id))).map((v) => v.sha256)
  await run(storage.activate("disk"))
  expect((await idle()).state).toBe("done")
  const rows = await run(store.artifactVersions(a.id))
  expect(rows.every((v) => v.storage === "disk")).toBe(true)
  expect(rows.map((v) => v.sha256)).toEqual(before)
  expect(await read(a.id, 3)).toBe("tres")
  expect(fake.objects.size).toBe(0)
})

test("reconciler: an old object with no row goes, a young one stays, a row without its object is reported, a trashed artifact is purged after retention", async () => {
  const a = await run(svc.writer.create(ana, { kind: "document", title: "Com orfaos" }))
  await write(a.id, "x")
  const orphan = join(root, "artifacts", "w", "ghost", "v1")
  mkdirSync(join(root, "artifacts", "w", "ghost"), { recursive: true })
  writeFileSync(orphan, "old")
  const old = new Date(Date.now() - 3 * 86_400_000)
  utimesSync(orphan, old, old)
  writeFileSync(join(root, "artifacts", "w", "ghost", "v2"), "young")
  await Effect.runPromise(disk.delete((await run(store.artifactVersion(a.id, 1)))!.blobKey)) // the row now has no object
  const trashed = await run(svc.writer.create(ana, { kind: "document", title: "Lixo" }))
  await write(trashed.id, "bye")
  await run(svc.writer.trash(ana, trashed.id))

  const dry = await run(storage.report(true))
  expect(dry.orphans.map((o) => o.key)).toEqual(["w/ghost/v1"])
  expect(dry.orphans[0]!.removed).toBe(false)
  expect(dry.missing).toEqual([{ artifactId: a.id, n: 1, storage: "disk" }])
  expect(dry.purged).toBe(0)

  const done = await run(reconcile({ store, blobs: storage.backends }, { now: Date.now() + 8 * 86_400_000, graceMs: 86_400_000 }))
  expect(done.purged).toBe(1)
  expect(await run(store.artifact(trashed.id))).toBeUndefined()
  expect(done.orphans.map((o) => o.key).sort()).toEqual(["w/ghost/v1", "w/ghost/v2"]) // eight days on, the young one is old too
  expect(await Effect.runPromise(disk.list("w/ghost"))).toEqual([])
})

test("a switch whose screen closes still starts its job, and a job that breaks doesn't count as running", async () => {
  await run(storage.configureS3(settings()))
  await run(storage.testS3())
  const real = store.setPreference
  // The request is left while its settings are being saved.
  const asked = Promise.withResolvers<void>()
  const slow = { ...store, setPreference: (k: string, v: string) => Effect.sync(asked.resolve).pipe(Effect.andThen(Effect.sleep("50 millis")), Effect.andThen(real(k, v))), versionsNotIn: () => Effect.die("broken") } as typeof store
  const own = await run(makeStorage({ store: slow, disk, secrets: { get: (n) => kept.get(n), fromEnv: () => false, names: () => [], set: () => Effect.void } }).pipe(Effect.provideService(Scope.Scope, scope)))
  const fiber = Effect.runFork(own.activate("s3"))
  await asked.promise
  await Effect.runPromise(Fiber.interrupt(fiber))
  for (let i = 0; i < 100 && (await run(own.status())).migration.state === "running"; i++) await Bun.sleep(20)
  expect((await run(own.status())).migration).toMatchObject({ state: "failed", reason: "unexpected" })
})

test("a version already saved keeps its object when who asked leaves at that moment", async () => {
  const a = await run(svc.writer.create(ana, { kind: "document", title: "Left" }))
  const saved = Promise.withResolvers<void>()
  const slow = { ...store, addArtifactVersion: (...args: Parameters<typeof store.addArtifactVersion>) => Effect.tap(store.addArtifactVersion(...args), () => Effect.andThen(Effect.sync(saved.resolve), Effect.sleep("50 millis"))) } as typeof store
  const other = buildArtifactService({ store: slow, blobs: storage.backends, dataDir: root, chatRoot: () => Effect.succeed(undefined) })
  const fiber = Effect.runFork(other.writer.writeVersion(ana, a.id, { bytes: bytes("kept"), contentType: "text/markdown", author: { type: "person", id: "ana" } }).pipe(Effect.provideService(People, { exists: () => true })))
  await saved.promise
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(await read(a.id)).toBe("kept")
})

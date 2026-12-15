// Artifacts owned by a document (an inline data table, spec 044 data tables "Inline in docs"): access is inherited from the
// document in one place (levels.ts), the list hides them, and they follow the document into the trash. Also the migration.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { People } from "../access.ts"
import { Store } from "../db.ts"
import { buildArtifactService } from "./artifact-service.ts"
import { singleBackend } from "./blob-store/blob-store.ts"
import { diskBlobStore } from "./blob-store/disk.ts"
import type { Principal } from "./service.ts"

const root = mkdtempSync(join(tmpdir(), "zorel-owned-"))
const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const dora: Principal = { type: "person", id: "dora", role: "member" }
let world!: ReturnType<typeof buildArtifactService> & { store: typeof Store.Service }
const scope = Scope.makeUnsafe()
beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  world = { store, ...buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) }) }
})
afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  rmSync(root, { recursive: true, force: true })
})
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const failure = async <A, E>(e: Effect.Effect<A, E>) => ((await Effect.runPromise(Effect.flip(e).pipe(Effect.provideService(People, { exists: () => true })))) as { _tag: string })._tag
const share = (id: string, rows: Array<{ id: string; level: "view" | "comment" | "edit" }>) => run(world.writer.setShare(ana, id, { workspace: "none", agents: "none", rows: rows.map((r) => ({ subject: "person" as const, ...r })) }))
const write = (who: Principal, id: string) => world.writer.writeVersion(who, id, { bytes: new TextEncoder().encode("{}"), contentType: "application/json", author: { type: "person", id: who.id } })
const doc = (title = "Plano") => run(world.writer.create(ana, { kind: "document", title }))
const table = (who: Principal, parentId: string, title = "Plano · tabela") => run(world.writer.create(who, { kind: "table", title, parentId }))

test("an owned table is as open as its document: edit follows edit, view follows view, nobody else sees it and nothing leaks", async () => {
  const d = await doc()
  const t = await table(ana, d.id)
  expect(t.parentId).toBe(d.id)
  expect(await failure(world.reader.get(caio, t.id))).toBe("artifact.not_found")
  await share(d.id, [{ id: "caio", level: "view" }])
  expect((await run(world.reader.get(caio, t.id))).access).toBe("view")
  expect(await failure(write(caio, t.id))).toBe("artifact.view_only")
  await share(d.id, [{ id: "caio", level: "edit" }])
  expect((await run(world.reader.get(caio, t.id))).access).toBe("edit")
  expect((await run(write(caio, t.id))).n).toBe(1)
  expect(await failure(world.reader.get(dora, t.id))).toBe("artifact.not_found") // not shared: the same answer as an id that is not there
  expect(await failure(world.reader.get(dora, "no-such"))).toBe("artifact.not_found")
  await share(d.id, [])
  expect(await failure(world.reader.get(caio, t.id))).toBe("artifact.not_found") // unsharing the document closes the table too
})

test("only someone who edits a document can give it a table, and only a table", async () => {
  const d = await doc()
  await share(d.id, [{ id: "caio", level: "view" }])
  expect(await failure(world.writer.create(caio, { kind: "table", title: "t", parentId: d.id }))).toBe("artifact.view_only")
  expect(await failure(world.writer.create(dora, { kind: "table", title: "t", parentId: d.id }))).toBe("artifact.not_found")
  expect(await failure(world.writer.create(ana, { kind: "board", title: "b", parentId: d.id }))).toBe("artifact.not_found")
  const other = await run(world.writer.create(ana, { kind: "sheet", title: "s" }))
  expect(await failure(world.writer.create(ana, { kind: "table", title: "t", parentId: other.id }))).toBe("artifact.not_found")
})

test("the list hides owned tables unless asked, a search finds them, and they follow the document into the trash and back", async () => {
  const d = await doc("Lista")
  const t = await table(ana, d.id, "Lista · tabela")
  const ids = async (f: Parameters<typeof world.reader.list>[1]) => (await run(world.reader.list(ana, f))).map((m) => m.id)
  expect(await ids({})).not.toContain(t.id)
  expect(await ids({})).toContain(d.id)
  expect(await ids({ owned: true })).toContain(t.id)
  expect(await ids({ q: "Lista · tabela" })).toContain(t.id)
  await run(world.writer.trash(ana, d.id))
  expect(await ids({ owned: true, trashed: true })).toContain(t.id)
  await run(world.writer.untrash(ana, d.id))
  expect(await ids({ owned: true })).toContain(t.id)
  await run(world.writer.remove(ana, d.id))
  expect(await failure(world.reader.get(ana, t.id))).toBe("artifact.not_found") // deleted for good with its document
})

test("the migration adds parent_id and its index", async () => {
  const file = join(root, "migration.db")
  const s = Scope.makeUnsafe()
  try {
    await Effect.runPromise(Layer.buildWithScope(Store.layer(file), s))
    const db = new Database(file, { readonly: true })
    expect((db.query("select name from pragma_table_info('artifacts') where name = 'parent_id'").all() as unknown[]).length).toBe(1)
    expect((db.query("select name from sqlite_master where type = 'index' and name = 'artifacts_by_parent'").all() as unknown[]).length).toBe(1)
    db.close()
  } finally {
    await Effect.runPromise(Scope.close(s, Exit.void))
  }
})

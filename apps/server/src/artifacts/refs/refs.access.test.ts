// The references against a real (in-memory) store and the real ArtifactReader / Writer: who may read decides every answer, the
// backlinks follow what is saved, and a viewer without access learns nothing from resolve, preview or used-in.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { People } from "../../access.ts"
import { Store } from "../../db.ts"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { buildArtifactService } from "../artifact-service.ts"
import { singleBackend } from "../blob-store/blob-store.ts"
import { diskBlobStore } from "../blob-store/disk.ts"
import type { Principal } from "../service.ts"
import { makePreviews } from "./preview.ts"
import { makeResolver } from "./resolver.ts"
import { makeUsedIn } from "./used-in.ts"
import { boardBytes, boardWithEmbeds, docBytes, refJson } from "./test-fixtures.ts"

const root = mkdtempSync(join(tmpdir(), "zorel-refs-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const scope = Scope.makeUnsafe()
let w!: { store: typeof Store.Service; svc: ReturnType<typeof buildArtifactService> }

beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  w = { store, svc: buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) }) }
})
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))

const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const refs = () => {
  const previews = makePreviews(w.svc.reader)
  return { previews, resolver: makeResolver(previews, { isLive: (id) => Effect.map(w.store.artifact(id), (r) => r !== undefined && r.trashedAt === null) }), usedIn: makeUsedIn(w.svc.reader, w.store) }
}
const make = async (kind: "document" | "board", bytes: Uint8Array) => {
  const meta = await run(w.svc.writer.create(ana, { kind, title: `${kind} ${crypto.randomUUID().slice(0, 4)}` }))
  await save(meta.id, bytes)
  return meta.id
}
const save = (id: string, bytes: Uint8Array) => run(w.svc.writer.writeVersion(ana, id, { bytes, contentType: "application/json", author: { type: "person", id: "ana" } }))
const share = (id: string, workspace: "none" | "view") => run(w.svc.writer.setShare(ana, id, { workspace, agents: "none", rows: [] }))
const usedIn = (who: Principal, id: string) => run(Effect.result(refs().usedIn(who, id)))
const ids = (r: { _tag: string; success?: Array<{ artifact: string }> }) => (r._tag === "Success" ? r.success!.map((u) => u.artifact) : r._tag)

test("saving a board rebuilds its references; saving it again replaces them", async () => {
  const source = await make("document", docBytes())
  const other = await make("document", docBytes())
  const embedder = await make("board", boardWithEmbeds(refJson(source), refJson(source, { kind: "page", id: "p1" })))
  expect((await run(w.store.artifactRefsTo(source))).map((r) => [r.fromArtifact, r.targetKind])).toEqual([[embedder, null], [embedder, "page"]])
  await save(embedder, boardWithEmbeds(refJson(other)))
  expect(await run(w.store.artifactRefsTo(source))).toEqual([])
  expect((await run(w.store.artifactRefsTo(other))).map((r) => r.fromArtifact)).toEqual([embedder])
  await save(embedder, boardBytes())
  expect(await run(w.store.artifactRefsTo(other))).toEqual([])
})

test("restoring and copying a version reindexes; deleting the embedder takes its rows", async () => {
  const source = await make("document", docBytes())
  const embedder = await make("board", boardWithEmbeds(refJson(source))) // version 1
  await save(embedder, boardBytes()) // version 2: no embed
  expect(await run(w.store.artifactRefsTo(source))).toEqual([])
  await run(w.svc.writer.restoreVersion(ana, embedder, 1))
  expect((await run(w.store.artifactRefsTo(source))).map((r) => r.fromArtifact)).toEqual([embedder])
  const copy = await run(w.svc.writer.copyVersion(ana, embedder, 1))
  expect((await run(w.store.artifactRefsTo(source))).map((r) => r.fromArtifact).sort()).toEqual([embedder, copy.id].sort())
  await run(w.svc.writer.remove(ana, embedder))
  expect((await run(w.store.artifactRefsTo(source))).map((r) => r.fromArtifact)).toEqual([copy.id])
})

test("used-in: only embedders the viewer may read, and only if the viewer may read the source", async () => {
  const source = await make("document", docBytes())
  const embedder = await make("board", boardWithEmbeds(refJson(source)))
  expect(ids(await usedIn(ana, source))).toEqual([embedder])
  // caio reads nothing: not found for the source, so no row at all
  expect(ids(await usedIn(caio, source))).toBe("Failure")
  // the source is shared, the embedder is not: he sees the source, with no embedder listed
  await share(source, "view")
  expect(ids(await usedIn(caio, source))).toEqual([])
  // the embedder is shared and the source is not: still not found
  await share(embedder, "view")
  expect(ids(await usedIn(caio, source))).toEqual([embedder])
  await share(source, "none")
  expect(ids(await usedIn(caio, source))).toBe("Failure")
  // a trashed embedder is no longer "used in"
  await share(source, "view")
  await run(w.svc.writer.trash(ana, embedder))
  expect(ids(await usedIn(ana, source))).toEqual([])
})

test("a viewer without access: denied from resolve (nothing else), not-shown from preview, and the same for a source that is not there", async () => {
  const source = await make("document", docBytes())
  const { resolver, previews } = refs()
  const target = { kind: "page" as const, id: "p1" }
  const [mine, denied, ghost] = await run(resolver.resolve(caio, [{ artifact: source, mode: "card", target }, { artifact: source, mode: "live" }, { artifact: "ghost", mode: "card" }]))
  expect([mine!.state, denied!.state, ghost!.state]).toEqual(["denied", "denied", "not_found"])
  for (const r of [mine!, denied!]) expect(Object.keys(r).sort()).toEqual(["ref", "state"])
  expect((await run(Effect.flip(previews.show(caio, source, { w: 480 }))))).toMatchObject({ why: "unreadable" })
  const [ok] = await run(resolver.resolve(ana, [{ artifact: source, mode: "card", target }]))
  expect(ok!.state).toBe("ok")
  // sharing turns denied into ok, with the title
  await share(source, "view")
  const [now] = await run(resolver.resolve(caio, [{ artifact: source, mode: "card" }]))
  expect([now!.state, now!.title]).toEqual(["ok", (await run(w.svc.reader.get(ana, source))).title])
})

test("trashing the source shows at resolve time: in trash for who can read it, nothing to rewrite", async () => {
  const source = await make("document", docBytes())
  const embedder = await make("board", boardWithEmbeds(refJson(source)))
  const { resolver } = refs()
  await run(w.svc.writer.trash(ana, source))
  expect(await run(resolver.resolve(ana, [{ artifact: source, mode: "card" }]))).toEqual([{ ref: { artifact: source, mode: "card" }, state: "not_found", inTrash: true }])
  expect((await run(w.store.artifactRefsTo(source))).map((r) => r.fromArtifact)).toEqual([embedder])
  await run(w.svc.writer.untrash(ana, source))
  expect((await run(resolver.resolve(ana, [{ artifact: source, mode: "card" }])))[0]!.state).toBe("ok")
})

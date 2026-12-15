// Who may make and revoke a public link, and what a link refuses, over a real in-memory store.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { People } from "../access.ts"
import { Store } from "../db.ts"
import { buildArtifactService } from "./artifact-service.ts"
import { singleBackend } from "./blob-store/blob-store.ts"
import { diskBlobStore } from "./blob-store/disk.ts"
import { buildLinks } from "./links.ts"
import type { Principal } from "./service.ts"

const root = mkdtempSync(join(tmpdir(), "zorel-links-"))
const scope = Scope.makeUnsafe()
const ana: Principal = { type: "person", id: "ana", role: "member" }
const bia: Principal = { type: "person", id: "bia", role: "admin" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const tag = async <A, E>(e: Effect.Effect<A, E>) => ((await Effect.runPromise(Effect.flip(e).pipe(Effect.provideService(People, { exists: () => true })))) as { _tag: string })._tag

let on = true
let links!: ReturnType<typeof buildLinks>
let svc!: ReturnType<typeof buildArtifactService>
let id = ""

beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  svc = buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "a"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) })
  links = buildLinks({ store, reader: svc.reader, linksOn: () => on })
  id = (await run(svc.writer.create(ana, { kind: "document", title: "Plano" }))).id
  await run(svc.writer.writeVersion(ana, id, { bytes: new TextEncoder().encode("v1"), contentType: "text/markdown", author: { type: "person", id: "ana" } }))
})
afterAll(async () => {
  rmSync(root, { recursive: true, force: true })
  await Effect.runPromise(Scope.close(scope, Exit.void))
})

test("the creator and an admin make links; someone who only sees the artifact is refused, and a stranger gets not-found", async () => {
  await run(svc.writer.setShare(ana, id, { workspace: "view", agents: "none", rows: [] }))
  expect(await tag(links.create(caio, id, {}))).toBe("artifact.sharing_forbidden")
  expect((await run(links.create(ana, id, {}))).token.length).toBeGreaterThanOrEqual(43) // 256 bits, base64url
  expect((await run(links.create(bia, id, {}))).link.createdBy).toBe("bia")
  await run(svc.writer.setShare(ana, id, { workspace: "none", agents: "none", rows: [] }))
  expect(await tag(links.create(caio, id, {}))).toBe("artifact.not_found")
  expect(await tag(links.list(caio, id))).toBe("artifact.not_found")
})

test("only the hash is kept, so a link made now opens, and expiry, revocation and the global switch close it", async () => {
  const made = await run(links.create(ana, id, { expiresAt: Date.now() + 60_000 }))
  expect((await run(links.open(made.token, undefined))).opened.size).toBe(2)
  const real = Date.now
  Date.now = () => real() + 120_000 // the clock moves past the expiry; no real wait, so a loaded machine can't open it too late
  try {
    expect((await Effect.runPromise(Effect.flip(links.open(made.token, undefined)))).why).toBe("gone")
  } finally {
    Date.now = real
  }

  const fresh = await run(links.create(ana, id, {}))
  on = false
  expect((await Effect.runPromise(Effect.flip(links.open(fresh.token, undefined)))).why).toBe("gone")
  on = true
  expect((await run(links.open(fresh.token, undefined))).linkId).toBe(fresh.link.id)
  expect(await tag(links.revoke(caio, fresh.link.id))).toBe("artifact.not_found")
  await run(links.revoke(ana, fresh.link.id))
  expect((await Effect.runPromise(Effect.flip(links.open(fresh.token, undefined)))).why).toBe("gone")
})

test("a link to a trashed artifact is gone, and one pinned to a version serves that version", async () => {
  await run(svc.writer.writeVersion(ana, id, { bytes: new TextEncoder().encode("second"), contentType: "text/markdown", author: { type: "person", id: "ana" } }))
  const pinned = await run(links.create(ana, id, { version: 1 }))
  const latest = await run(links.create(ana, id, {}))
  expect((await run(links.open(pinned.token, undefined))).opened.size).toBe(2)
  expect((await run(links.open(latest.token, undefined))).opened.size).toBe(6)
  await run(svc.writer.trash(ana, id))
  expect((await Effect.runPromise(Effect.flip(links.open(latest.token, undefined)))).why).toBe("gone")
})

test("enabled follows the global switch", () => {
  on = true
  expect(links.enabled()).toBe(true)
  on = false
  expect(links.enabled()).toBe(false)
})

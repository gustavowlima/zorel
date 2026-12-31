// The rooms on the real store, access check and writer: what a deleted artifact and a storage that fails do to them.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { People } from "#server/access/access"
import { buildArtifactService } from "../artifacts/artifact-service"
import { BlobIo, type BlobStoreShape, singleBackend } from "../artifacts/blob-store/blob-store"
import { diskBlobStore } from "../artifacts/blob-store/disk"
import { ArtifactReader, ArtifactWriter, type Principal } from "../artifacts/service"
import { Store } from "../db"
import { CLOSE, type Rooms } from "./rooms"
import { LiveRooms, LiveRoomsLive } from "./service"

const root = mkdtempSync(join(tmpdir(), "zorel-live-service-"))
const scope = Scope.makeUnsafe()
const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))

let broken = false
let rooms!: Rooms
let writer!: ReturnType<typeof buildArtifactService>["writer"]
let reader!: ReturnType<typeof buildArtifactService>["reader"]

beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  const disk = diskBlobStore(join(root, "artifacts"))
  const blobs: BlobStoreShape = { ...disk, put: (...put) => (broken ? Effect.fail(new BlobIo({ message: "ENOSPC" })) : disk.put(...put)) }
  ;({ reader, writer } = buildArtifactService({ store, blobs: singleBackend(blobs), dataDir: root, chatRoot: () => Effect.succeed(undefined) }))
  const services = Layer.mergeAll(Layer.succeed(Store, store), Layer.succeed(ArtifactReader, reader), Layer.succeed(ArtifactWriter, writer))
  rooms = Context.get(await Effect.runPromise(Layer.buildWithScope(LiveRoomsLive.pipe(Layer.provide(services)), scope)), LiveRooms)
  await Bun.sleep(50) // the re-check listens to the changes from the next tick on
})
afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  rmSync(root, { recursive: true, force: true })
})

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(10)
  expect(ok(), what).toBe(true)
}

test("an artifact deleted for good while open closes its room, and access removed elsewhere still closes the socket", async () => {
  const share = (level: "edit" | "none") => ({ workspace: level, agents: "none", rows: [] }) as const
  const gone = await run(writer.create(ana, { kind: "document", title: "Gone" }))
  const kept = await run(writer.create(ana, { kind: "document", title: "Kept" }))
  await run(writer.setShare(ana, kept.id, share("edit")))
  const closed: Record<string, number> = {}
  const open = (who: Principal, id: string) => run(rooms.join(who, id, { send: () => {}, close: (code) => { closed[`${who.id} ${id}`] = code } }))
  await open(ana, gone.id)
  await open(caio, kept.id)
  expect(rooms.open).toBe(2)

  await run(writer.remove(ana, gone.id))
  await until(() => closed[`ana ${gone.id}`] === CLOSE.gone && rooms.open === 1, "the deleted one closes")
  await run(writer.setShare(ana, kept.id, share("none")))
  await until(() => closed[`caio ${kept.id}`] === CLOSE.gone, "the person whose access was removed is out")
})

test("a version the storage could not keep leaves the room unsaved: the next save fails too, and saves once it answers", async () => {
  const a = await run(writer.create(ana, { kind: "document", title: "Text" }))
  const session = await run(rooms.agent(ana, a.id, "run"))
  session.doc.getText("t").insert(0, "keep me")
  broken = true
  expect((await run(Effect.flip(rooms.save(a.id))))._tag).toBe("LiveIo")
  expect((await run(Effect.flip(rooms.save(a.id))))._tag).toBe("LiveIo")
  broken = false
  await run(rooms.save(a.id))
  expect((await run(reader.versions(ana, a.id))).length).toBeGreaterThan(0)
  await run(session.finish)
})

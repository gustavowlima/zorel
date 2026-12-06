// The artifacts routes (spec 044). Handlers only turn a request into a call on ArtifactReader / ArtifactWriter, which
// own the access check. The byte routes (upload, bytes, thumb) are raw, outside HttpApi, in raw-routes.ts; both are
// registered through this one export so main.ts keeps a single line for artifacts.
import { Api } from "@zorel/contracts"
import { Effect, Layer } from "effect"
import { Store } from "../db.ts"
import { HttpApiBuilder } from "effect/http-api"
import { ArtifactServiceLive } from "./artifact-service.ts"
import { bytesOf } from "./blob-store/blob-store.ts"
import { DiskBlobStoreLive } from "./blob-store/disk.ts"
import { ArtifactStorage, ArtifactStorageLive } from "./storage.ts"
import { ArtifactLinks, ArtifactLinksLive } from "./links.ts"
import { linkRoutes } from "./link-routes.ts"
import { storageRoutes } from "./storage-routes.ts"
import { liveSocket } from "../live/routes.ts"
import { LiveRooms, LiveRoomsLive } from "../live/service.ts"
import { artifactAsSheet, artifactSheetRead } from "./sheet-routes.ts"
import { artifactBytes, artifactThumb, artifactUpload } from "./raw-routes.ts"
import { personOf } from "./person.ts"
import { ArtifactReader, ArtifactWriter, type ArtifactFilter, type Principal } from "./service.ts"

type Query = { q?: string; kind?: ArtifactFilter["kind"]; owner?: string; chat?: string; project?: string; trashed?: "1" | "0"; before?: number; limit?: number }
const filterOf = (q: Query): ArtifactFilter => ({
  ...(q.q !== undefined && { q: q.q }), ...(q.kind !== undefined && { kind: q.kind }), ...(q.owner !== undefined && { owner: q.owner }), ...(q.chat !== undefined && { chat: q.chat }),
  ...(q.project !== undefined && { project: q.project }), ...(q.trashed !== undefined && { trashed: q.trashed === "1" }), ...(q.before !== undefined && { before: q.before }), ...(q.limit !== undefined && { limit: q.limit })
})

const Group = HttpApiBuilder.group(Api, "artifacts", (h) =>
  Effect.gen(function* () {
    const reader = yield* ArtifactReader
    const writer = yield* ArtifactWriter
    const rooms = yield* LiveRooms
    const store = yield* Store
    // The chats this person used for the artifact (plan 3.6); touching one also proves they may see the artifact.
    const chatsOf = (who: Principal, id: string) => Effect.map(store.artifactChatsOf(id, who.id), (rows) => rows.map((r) => ({ chatId: r.chatId, usedAt: r.usedAt })))
    // A restored version goes into the live state too: open rooms show it now, a closed one loads it next time.
    const restored = (who: Principal, id: string, n: number) =>
      Effect.gen(function* () {
        const meta = yield* writer.restoreVersion(who, id, n)
        const bytes = yield* reader.open(who, id, n).pipe(
          Effect.flatMap((file) => file.body()),
          Effect.flatMap(bytesOf),
          Effect.catchTag("BlobIo", Effect.die), // an unreadable stored object is not "not found": it is a fault
          Effect.option
        )
        if (bytes._tag === "Some") yield* rooms.restore(who, id, bytes.value).pipe(Effect.catch((e) => Effect.logWarning(`live restore of ${id} failed: ${String(e)}`)))
        return meta
      })
    // Each handler: who asks, then one call. The service decides access and answers not-allowed as not-found.
    const as = <A, E>(f: (who: Principal) => Effect.Effect<A, E>) => Effect.flatMap(personOf, f)
    return h
      .handle("list", ({ query }) => as((who) => reader.list(who, filterOf(query))))
      .handle("create", ({ payload }) => as((who) => writer.create(who, payload)))
      .handle("get", ({ params }) => as((who) => reader.get(who, params.id)))
      .handle("trash", ({ params }) => as((who) => writer.trash(who, params.id)))
      .handle("restore", ({ params }) => as((who) => writer.untrash(who, params.id)))
      .handle("remove", ({ params }) => as((who) => writer.remove(who, params.id)))
      .handle("versions", ({ params }) => as((who) => reader.versions(who, params.id)))
      .handle("version", ({ params }) => as((who) => reader.version(who, params.id, params.n)))
      .handle("restoreVersion", ({ params }) => as((who) => restored(who, params.id, params.n)))
      .handle("nameVersion", ({ params, payload }) => as((who) => writer.nameVersion(who, params.id, params.n, payload.name)))
      .handle("copyVersion", ({ params, payload }) => as((who) => writer.copyVersion(who, params.id, params.n, payload.title)))
      .handle("chats", ({ params }) => as((who) => Effect.andThen(reader.get(who, params.id), chatsOf(who, params.id))))
      .handle("useChat", ({ params }) => as((who) => Effect.andThen(Effect.andThen(reader.get(who, params.id), store.touchArtifactChat(params.id, params.chatId, who.id, Date.now())), chatsOf(who, params.id))))
      .handle("share", ({ params }) => as((who) => reader.share(who, params.id)))
      .handle("setShare", ({ params, payload }) => as((who) => writer.setShare(who, params.id, payload)))
  })
)

const Raw = Layer.unwrap(
  Effect.gen(function* () {
    const reader = yield* ArtifactReader
    const writer = yield* ArtifactWriter
    const rooms = yield* LiveRooms
    const storage = yield* ArtifactStorage
    const links = yield* ArtifactLinks
    return Layer.mergeAll(...storageRoutes(storage), ...linkRoutes(links), artifactUpload(writer), artifactBytes(reader), artifactThumb(reader), artifactSheetRead(reader), artifactAsSheet(reader, writer, rooms), liveSocket(rooms))
  })
)

// The live rooms (spec 045) are built once here and shared by the socket route.
const Live = LiveRoomsLive.pipe(Layer.provide(ArtifactServiceLive))
// One storage manager for everything below (layers are shared by reference): the active backend is its state.
const Storage = ArtifactStorageLive.pipe(Layer.provide(DiskBlobStoreLive))
export const ArtifactsRoutes = Layer.mergeAll(Group, Raw).pipe(Layer.provide(Live), Layer.provide(ArtifactLinksLive), Layer.provide(ArtifactServiceLive), Layer.provide(Storage))

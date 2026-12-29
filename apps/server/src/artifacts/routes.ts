// The artifacts routes (spec 044). Handlers only turn a request into a call on ArtifactReader / ArtifactWriter, which
// own the access check. The byte routes (upload, bytes, thumb) are raw, outside HttpApi, in raw-routes.ts; both are
// registered through this one export so main.ts keeps a single line for artifacts.
import { Api } from "@zorel/contracts"
import type { NewArtifact } from "@zorel/contracts/artifacts"
import { randomId, serialize, type StarterLocale, starterTable } from "@zorel/table-core"
import { Effect, Layer } from "effect"
import { Store } from "../db"
import { HttpApiBuilder } from "effect/http-api"
import { tableExcerpt } from "./excerpt"
import { ArtifactServiceLive } from "./artifact-service"
import { ArtifactFolders, ArtifactFoldersLive } from "./folders"
import { bytesOf } from "./blob-store/blob-store"
import { DiskBlobStoreLive } from "./blob-store/disk"
import { ArtifactStorage, ArtifactStorageLive } from "./storage"
import { ArtifactLinks, ArtifactLinksLive } from "./links"
import { linkRoutes } from "./link-routes"
import { storageRoutes } from "./storage-routes"
import { liveSocket } from "../live/routes"
import { LiveRooms, LiveRoomsLive } from "../live/service"
import { GoogleCalendar } from "#server/agenda/google"
import { artifactAsSheet, artifactGoogleSheet, artifactSheetExport, artifactSheetRead } from "./sheet-routes"
import { artifactBytes, artifactThumb, artifactUpload } from "./raw-routes"
import { personOf } from "./person"
import { programRoutes } from "../programs/mcp"
import { principalOf } from "../live/agent-tools"
import { commentRoutes } from "./comments/routes"
import { CommentService, CommentServiceLive } from "./comments/service"
import { refRoutes } from "./refs/routes"
import { RefResolver, RefResolverLive } from "./refs/service"
import { ArtifactReader, ArtifactWriter, type ArtifactFilter, type Principal } from "./service"

type Query = { q?: string; kind?: ArtifactFilter["kind"]; owner?: string; chat?: string; project?: string; folder?: string; trashed?: "1" | "0"; owned?: "1" | "0"; before?: number; limit?: number }
const filterOf = (q: Query): ArtifactFilter => ({
  ...(q.q !== undefined && { q: q.q }), ...(q.kind !== undefined && { kind: q.kind }), ...(q.owner !== undefined && { owner: q.owner }), ...(q.chat !== undefined && { chat: q.chat }),
  ...(q.project !== undefined && { project: q.project }), ...(q.folder !== undefined && { folder: q.folder === "root" ? null : q.folder }), ...(q.trashed !== undefined && { trashed: q.trashed === "1" }), ...(q.owned !== undefined && { owned: q.owned === "1" }), ...(q.before !== undefined && { before: q.before }), ...(q.limit !== undefined && { limit: q.limit })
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
        // What was typed since the last version is saved before the restore replaces it; a save that fails stops here.
        if ((yield* reader.level(who, id)) === "edit") yield* rooms.save(id).pipe(Effect.orDie)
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
    // A table made in another language than the stored default: its starter columns and view in the person's words, as the
    // first version and the live state (the same steps as an imported sheet).
    const starterOf = (who: Principal, payload: typeof NewArtifact.Type, locale: StarterLocale) =>
      Effect.gen(function* () {
        const meta = yield* writer.create(who, payload)
        const bytes = new TextEncoder().encode(serialize(starterTable(randomId, locale)))
        yield* writer.writeVersion(who, meta.id, { bytes, contentType: "application/json", author: { type: "person", id: who.id }, excerpt: tableExcerpt({ bytes, contentType: "application/json" }) }).pipe(Effect.catchTag("artifact.too_large", Effect.die)) // its card shows the real (empty) header at once
        yield* rooms.restore(who, meta.id, bytes).pipe(Effect.catch((e) => Effect.logWarning(`live starter of ${meta.id} failed: ${String(e)}`)))
        return yield* reader.get(who, meta.id)
      })
    // Each handler: who asks, then one call. The service decides access and answers not-allowed as not-found.
    const as = <A, E>(f: (who: Principal) => Effect.Effect<A, E>) => Effect.flatMap(personOf, f)
    return h
      .handle("list", ({ query }) => as((who) => reader.list(who, filterOf(query))))
      .handle("create", ({ payload }) => as((who) => (payload.kind === "table" && payload.locale ? starterOf(who, payload, payload.locale) : writer.create(who, payload))))
      .handle("get", ({ params }) => as((who) => reader.get(who, params.id)))
      .handle("trash", ({ params }) => as((who) => writer.trash(who, params.id)))
      .handle("restore", ({ params }) => as((who) => writer.untrash(who, params.id)))
      .handle("move", ({ params, payload }) => as((who) => writer.move(who, params.id, payload.folderId, payload.confirm)))
      .handle("rename", ({ params, payload }) => as((who) => writer.rename(who, params.id, payload.title)))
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

const FoldersGroup = HttpApiBuilder.group(Api, "artifactFolders", (h) =>
  Effect.gen(function* () {
    const folders = yield* ArtifactFolders
    const as = <A, E>(f: (who: Principal) => Effect.Effect<A, E>) => Effect.flatMap(personOf, f)
    return h
      .handle("list", () => as((who) => folders.list(who)))
      .handle("create", ({ payload }) => as((who) => folders.create(who, payload)))
      .handle("rename", ({ params, payload }) => as((who) => folders.rename(who, params.id, payload.name)))
      .handle("move", ({ params, payload }) => as((who) => folders.move(who, params.id, payload.parentId, payload.confirm)))
      .handle("share", ({ params }) => as((who) => folders.share(who, params.id)))
      .handle("setShare", ({ params, payload }) => as((who) => folders.setShare(who, params.id, payload)))
      .handle("remove", ({ params }) => as((who) => folders.remove(who, params.id)))
  })
)

const Raw = Layer.unwrap(
  Effect.gen(function* () {
    const reader = yield* ArtifactReader
    const writer = yield* ArtifactWriter
    const rooms = yield* LiveRooms
    const storage = yield* ArtifactStorage
    const links = yield* ArtifactLinks
    const refs = yield* RefResolver
    const comments = yield* CommentService
    const programs = programRoutes({ store: yield* Store, reader, writer, rooms, refs: { resolve: (ctx, list) => refs.resolve(principalOf(ctx), list) } })
    return Layer.mergeAll(...programs, ...storageRoutes(storage), ...linkRoutes(links), ...refRoutes(refs), ...commentRoutes(comments), artifactUpload(writer), artifactBytes(reader), artifactThumb(reader), artifactSheetRead(reader), artifactSheetExport(reader, rooms), artifactGoogleSheet(reader, rooms, yield* GoogleCalendar), artifactAsSheet(reader, writer, rooms), liveSocket(rooms))
  })
)

// The live rooms (spec 045) are built once here and shared by the socket route.
const Live = LiveRoomsLive.pipe(Layer.provide(RefResolverLive.pipe(Layer.provide(ArtifactServiceLive))), Layer.provide(CommentServiceLive.pipe(Layer.provide(ArtifactServiceLive))), Layer.provide(ArtifactServiceLive))
// One storage manager for everything below (layers are shared by reference): the active backend is its state.
const Storage = ArtifactStorageLive.pipe(Layer.provide(DiskBlobStoreLive))
export const ArtifactsRoutes = Layer.mergeAll(Group, FoldersGroup, Raw).pipe(Layer.provide(Live), Layer.provide(ArtifactFoldersLive), Layer.provide(ArtifactLinksLive), Layer.provide(RefResolverLive), Layer.provide(CommentServiceLive), Layer.provide(ArtifactServiceLive), Layer.provide(Storage))

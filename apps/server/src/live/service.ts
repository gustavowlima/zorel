// Wires the rooms to the server: the store keeps the rows, ArtifactReader decides the level, ArtifactWriter saves the
// versions through the kind adapter. `LiveRooms` is the one instance of the rooms; the socket route (routes.ts) and the
// agent tools (W9: `rooms.agent(...)`) both take it from here.
import type { EditableKind } from "@zorel/contracts/artifacts"
import { Cause, Context, Effect, Layer, Option, Stream } from "effect"
import * as Y from "yjs"
import { Store } from "../db"
import { changes } from "#server/lib/changes"
import { bytesOf } from "../artifacts/blob-store/blob-store"
import { backfillExcerpts } from "../artifacts/excerpt-backfill"
import { excerptOf } from "../artifacts/excerpt"
import { KIND_ADAPTERS } from "../artifacts/kinds/index"
import { CommentService } from "../artifacts/comments/service"
import { RefResolver } from "../artifacts/refs/service"
import { ArtifactReader, ArtifactWriter } from "../artifacts/service"
import { Runtime } from "../runtime"
import { principalOf } from "./agent-tools"
import { agentTools } from "./agent-tools"
import { LiveIo, makeRooms, type Rooms, type RoomsDeps } from "./rooms"

export class LiveRooms extends Context.Service<LiveRooms, Rooms>()("LiveRooms") {}

const EDITABLE: ReadonlySet<string> = new Set<EditableKind>(["document", "sheet", "board"])
/** A saved version after this much quiet (plan Q6; it was 30 s, now short so embeds of the document follow it closely). */
export const IDLE_MS = 3_000
/** Editing that never pauses still gets a version this often. */
const MAX_DIRTY_MS = 60_000
const COMPACT_EVERY = 200
/** Live cuts by one author in the same clock window of this size keep only the newest. */
const HISTORY_WINDOW_MS = 5 * 60_000
const windowOf = (at: number) => Math.floor(at / HISTORY_WINDOW_MS)

/** What the store, the writer or an adapter failed or broke with (they die on a database or a disk error) becomes the room's one failure; the cause goes to the log only. */
const io = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, LiveIo> =>
  Effect.catchCause(work, (cause) => (Cause.hasInterrupts(cause) ? Effect.interrupt : Effect.fail(new LiveIo({ cause: Cause.squash(cause) }))))

export const LiveRoomsLive = Layer.effect(
  LiveRooms,
  Effect.gen(function* () {
    const store = yield* Store
    const reader = yield* ArtifactReader
    const writer = yield* ArtifactWriter
    // The version each artifact's room cut last on its own (no agent run), the only kind a later cut may drop: a restore,
    // an upload or an agent's save is never in here. Forgotten at a restart, which only keeps one version more.
    const lastCut = new Map<string, number>()
    const deps: RoomsDeps = {
      kindOf: (id) =>
        io(Effect.map(store.artifact(id), (row) => (row && row.source === "own" && !row.trashedAt && EDITABLE.has(row.kind) ? (row.kind as EditableKind) : undefined))),
      level: (who, id) => io(reader.level(who, id)),
      fromSnapshot: (kind, doc, bytes, by) => io(KIND_ADAPTERS[kind].fromSnapshot(doc, bytes, { type: by.type, id: by.id })),
      empty: (kind) => KIND_ADAPTERS[kind].empty(),
      load: (id) => io(store.liveLoad(id)),
      current: (id) =>
        io(
          Effect.gen(function* () {
            const row = yield* store.artifact(id)
            if (!row || row.currentVersion === 0) return undefined
            const opened = yield* reader.openShared(id)
            return { bytes: yield* Effect.flatMap(opened.body(), bytesOf), by: row.ownerType === "agent" ? { type: "agent" as const, id: row.ownerId, chatId: null } : { type: "person" as const, id: row.ownerId, role: "member" as const } }
          })
        ),
      append: (id, update) => io(store.liveAppend(id, update, Date.now())),
      // An artifact deleted for good while its room was open has nothing left to save: no version, no state.
      compact: (id, state, upTo) => io(Effect.flatMap(store.artifact(id), (row) => (row ? store.liveCompact(id, state, upTo, Date.now()) : Effect.void))),
      cut: (id, kind, doc, by, runId, keep) =>
        io(Effect.gen(function* () {
          const row = yield* store.artifact(id)
          if (!row) return undefined
          const snap = yield* Effect.try(() => KIND_ADAPTERS[kind].toSnapshot(doc))
          // A new artifact has no version yet: version 1 is "Criado", the empty start, so the first edits are version 2.
          if (row.currentVersion === 0) {
            const start = yield* Effect.try(() => {
              const fresh = new Y.Doc()
              Y.applyUpdate(fresh, KIND_ADAPTERS[kind].empty())
              return KIND_ADAPTERS[kind].toSnapshot(fresh)
            })
            const owner = { type: row.ownerType === "agent" ? ("agent" as const) : ("person" as const), id: row.ownerId }
            yield* writer.writeVersion(by, id, { bytes: start.bytes, contentType: start.contentType, author: owner })
          }
          const author = { type: by.type === "agent" ? ("agent" as const) : ("person" as const), id: by.id, ...(runId !== undefined && { runId }) }
          const excerpt = yield* excerptOf(kind, snap, doc)
          const before = lastCut.get(id) === row.currentVersion ? yield* store.artifactVersion(id, row.currentVersion) : undefined
          const version = yield* writer.writeVersion(by, id, { bytes: snap.bytes, contentType: snap.contentType, author, excerpt })
          if (runId !== undefined) return version.n
          lastCut.set(id, version.n)
          // The next number only: a restore or an upload that landed in between keeps what was there before it.
          if (!keep && before && before.n === version.n - 1 && before.authorType === author.type && before.authorId === author.id && windowOf(before.createdAt) === windowOf(version.createdAt)) {
            yield* writer.dropVersion(id, before.n).pipe(Effect.catchCause((c) => Effect.logWarning(`live: could not drop version ${before.n} of ${id}`, c)))
          }
          return version.n
        })),
      identity: (who) => (who.type === "agent" ? io(Effect.map(store.agent(who.id), (a) => ({ name: a?.name }))) : Effect.succeed({ name: undefined })),
      idleMs: IDLE_MS,
      maxDirtyMs: MAX_DIRTY_MS,
      compactEvery: COMPACT_EVERY
    }
    const rooms = yield* makeRooms(deps)
    // Anyone's change of an artifact (a share, a trash) re-asks every open socket its level.
    yield* Stream.fromPubSub(changes).pipe(
      Stream.filter((c) => c.list === "artifacts"),
      Stream.runForEach(() => rooms.recheck),
      Effect.forkScoped
    )
    // Old previews become the current format once, in the background: a failure is logged per artifact and never stops the start.
    yield* backfillExcerpts({ store, versionBytes: (id) => reader.openShared(id).pipe(Effect.flatMap((o) => o.body()), Effect.flatMap(bytesOf)) }).pipe(
      Effect.catchCause((cause) => Effect.logWarning("excerpt backfill failed", cause)),
      Effect.forkScoped
    )
    // The agent tools (docs, sheets, boards) use these same rooms: one instance for the sockets and the turns.
    // Without a runtime (the rooms alone, in a test) there are no turns to serve.
    const runtime = yield* Effect.serviceOption(Runtime)
    // Embeds resolve with the same RefResolver as the web (when the app provides it), as whoever acts: a denied ref is refused.
    const resolver = yield* Effect.serviceOption(RefResolver)
    const refs = Option.isSome(resolver) ? { resolve: (ctx: Parameters<typeof principalOf>[0], list: Parameters<typeof resolver.value.resolve>[1]) => resolver.value.resolve(principalOf(ctx), list) } : undefined
    const comments = yield* Effect.serviceOption(CommentService) // the agents comment as themselves, through the same service as the web
    const unwire = Option.isSome(runtime) ? runtime.value.attachArtifactPorts(agentTools(rooms, { reader, writer, ...(refs && { refs }), ...(Option.isSome(comments) && { comments: comments.value }) })) : () => {}
    yield* Effect.addFinalizer(() => Effect.sync(unwire).pipe(Effect.andThen(rooms.flush)))
    return rooms
  })
)

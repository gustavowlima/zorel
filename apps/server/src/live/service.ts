// Wires the rooms to the server: the store keeps the rows, ArtifactReader decides the level, ArtifactWriter saves the
// versions through the kind adapter. `LiveRooms` is the one instance of the rooms; the socket route (routes.ts) and the
// agent tools (W9: `rooms.agent(...)`) both take it from here.
import type { EditableKind } from "@zorel/contracts/artifacts"
import { Context, Effect, Layer, Option, Stream } from "effect"
import { Store } from "../db.ts"
import { changes } from "../changes.ts"
import { KIND_ADAPTERS } from "../artifacts/kinds/index.ts"
import { ArtifactReader, ArtifactWriter } from "../artifacts/service.ts"
import { Runtime } from "../runtime.ts"
import { agentTools } from "./agent-tools.ts"
import { LiveIo, makeRooms, type Rooms, type RoomsDeps } from "./rooms.ts"

export class LiveRooms extends Context.Service<LiveRooms, Rooms>()("LiveRooms") {}

const EDITABLE: ReadonlySet<string> = new Set<EditableKind>(["document", "sheet", "board"])
/** A saved version after this much quiet (plan Q6). */
export const IDLE_MS = 30_000
const COMPACT_EVERY = 200

/** What the store, the writer or an adapter failed with becomes the room's one failure; the cause goes to the log only. */
const io = <A, E>(work: Effect.Effect<A, E>) => Effect.mapError(work, (cause) => new LiveIo({ cause }))

export const LiveRoomsLive = Layer.effect(
  LiveRooms,
  Effect.gen(function* () {
    const store = yield* Store
    const reader = yield* ArtifactReader
    const writer = yield* ArtifactWriter
    const deps: RoomsDeps = {
      kindOf: (id) =>
        store.artifact(id).pipe(
          Effect.map((row) => (row && row.source === "own" && !row.trashedAt && EDITABLE.has(row.kind) ? (row.kind as EditableKind) : undefined))
        ),
      level: (who, id) => reader.level(who, id),
      fromSnapshot: (kind, doc, bytes, by) => io(KIND_ADAPTERS[kind].fromSnapshot(doc, bytes, { type: by.type, id: by.id })),
      empty: (kind) => KIND_ADAPTERS[kind].empty(),
      load: (id) => store.liveLoad(id),
      append: (id, update) => store.liveAppend(id, update, Date.now()),
      compact: (id, state, upTo) => store.liveCompact(id, state, upTo, Date.now()),
      cut: (id, kind, doc, by, runId) =>
        Effect.gen(function* () {
          const snap = yield* io(Effect.try(() => KIND_ADAPTERS[kind].toSnapshot(doc)))
          const author = { type: by.type === "agent" ? ("agent" as const) : ("person" as const), id: by.id, ...(runId !== undefined && { runId }) }
          const version = yield* io(writer.writeVersion(by, id, { bytes: snap.bytes, contentType: snap.contentType, author }))
          return version.n
        }),
      identity: (who) => (who.type === "agent" ? store.agent(who.id).pipe(Effect.map((a) => ({ name: a?.name }))) : Effect.succeed({ name: undefined })),
      idleMs: IDLE_MS,
      compactEvery: COMPACT_EVERY
    }
    const rooms = yield* makeRooms(deps)
    // Anyone's change of an artifact (a share, a trash) re-asks every open socket its level.
    yield* Stream.fromPubSub(changes).pipe(
      Stream.filter((c) => c.list === "artifacts"),
      Stream.runForEach(() => rooms.recheck.pipe(Effect.catch((e) => Effect.logWarning("live: could not re-check the open sockets", e)))),
      Effect.forkScoped
    )
    // The agent tools (docs, sheets, boards) use these same rooms: one instance for the sockets and the turns.
    // Without a runtime (the rooms alone, in a test) there are no turns to serve.
    const runtime = yield* Effect.serviceOption(Runtime)
    const unwire = Option.isSome(runtime) ? runtime.value.attachArtifactPorts(agentTools(rooms, { reader, writer })) : () => {}
    yield* Effect.addFinalizer(() => Effect.sync(unwire).pipe(Effect.andThen(rooms.flush)))
    return rooms
  })
)

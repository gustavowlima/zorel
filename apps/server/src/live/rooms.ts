// Live rooms (spec 045, plan 3.3): one Yjs document per artifact in memory, shared by every socket and every agent run
// that works on it. The room itself is a synchronous in-memory state machine (Yjs callbacks and socket frames are
// synchronous), so it stays plain TypeScript; everything that touches the outside (the store, the access check, the
// version cut) is an Effect from `RoomsDeps`, and everything the room does later (saving rows in order, the idle cut,
// unloading) runs as fibers in the scope `makeRooms` was given, so closing the scope stops every one of them.
// live/service.ts wires the deps to the store, the access check and the writer.
//
// The rules a room keeps:
//  - a socket is `writable` only while the access check says edit; a read-only socket still syncs down and shows its
//    cursor but every write frame from it is dropped, and `recheck` re-asks after any access change;
//  - an awareness frame never carries an identity the socket was not given: kind and id are set here (the name too, when the server knows it), and `working`
//    (an agent is changing this) only comes from a server-side agent session;
//  - saved versions are cut on idle, when the last socket leaves, and at the start and end of an agent run.
import type { AccessLevel, EditableKind } from "@zorel/contracts/artifacts"
import { Data, Deferred, Effect, Exit, Option, Semaphore, type Fiber, type Scope } from "effect"
import * as awarenessProtocol from "y-protocols/awareness"
import * as Y from "yjs"
import type { Principal } from "../artifacts/service"
import { scopedFork } from "#server/lib/scoped-run"
import { accessFrame, awarenessFrame, parse, readAwareness, syncStep1, syncUpdate, writeAwareness } from "./protocol"

/** The store, the access check or a kind adapter failed under a room (the cause is for the log, never for a client). */
export class LiveIo extends Data.TaggedError("LiveIo")<{ readonly cause: unknown }> {}
/** The principal may not open this room (not there, or not allowed: both look the same). */
export class LiveDenied extends Data.TaggedError("LiveDenied")<{}> {}

/** What the room reads and writes outside itself. */
export interface RoomsDeps {
  /** The kind of an artifact that can be edited live, or undefined (not found, or a file with no adapter). */
  kindOf(artifactId: string): Effect.Effect<EditableKind | undefined, LiveIo>
  level(who: Principal, artifactId: string): Effect.Effect<AccessLevel, LiveIo>
  /** The first state of a new artifact (the kind adapter's `empty()`). */
  empty(kind: EditableKind): Uint8Array
  load(artifactId: string): Effect.Effect<{ readonly state: Uint8Array | undefined; readonly updates: ReadonlyArray<{ readonly id: number; readonly update: Uint8Array }> }, LiveIo>
  /** The artifact's saved version, when it has one: where a room with no live state yet starts. */
  current(artifactId: string): Effect.Effect<{ readonly bytes: Uint8Array; readonly by: Principal } | undefined, LiveIo>
  append(artifactId: string, update: Uint8Array): Effect.Effect<number, LiveIo>
  compact(artifactId: string, state: Uint8Array, upTo: number): Effect.Effect<void, LiveIo>
  /** Puts a saved version's bytes into the room's document (the kind adapter's `fromSnapshot`); fails when they are not readable. */
  fromSnapshot(kind: EditableKind, doc: Y.Doc, bytes: Uint8Array, by: Principal): Effect.Effect<void, LiveIo>
  /** A saved version of the room's document; succeeds with its number. `keep`: it must not replace the one before it. */
  cut(artifactId: string, kind: EditableKind, doc: Y.Doc, by: Principal, runId?: string, keep?: boolean): Effect.Effect<number | undefined, LiveIo>
  /** The name the server knows (an agent's); a person's is the one their client shows, capped, until a team directory exists. */
  identity(who: Principal): Effect.Effect<{ readonly name: string | undefined }, LiveIo>
  idleMs: number
  /** The longest unsaved changes wait for a quiet spell before a version is cut anyway. */
  maxDirtyMs: number
  /** Updates since the last compaction after which the rows are folded into one state. */
  compactEvery: number
}

/** One socket as the room sees it: the route gives frames in and takes frames out. */
export interface Conn {
  send(frame: Uint8Array): void
  close(code: number): void
}

export interface Joined {
  /** One frame from the socket. */
  receive(frame: Uint8Array): void
  leave: Effect.Effect<void>
}

/** The socket close codes the client reads (4401 is the session's own, in the transports). */
export const CLOSE = { badFrame: 4400, gone: 4404, tooMuch: 4413 } as const
// What one socket may send (security audit 2026-12-07): a frame's size, how many a second (each write is a saved row), and
// the awareness ids it may hold. A legit editor stays far under all of them; past one the socket is closed.
export const LIVE_LIMITS = { writeBytes: 8 * 1024 * 1024, awarenessBytes: 16 * 1024, framesPerSecond: 200, awarenessIds: 8 } as const

/** The agent's hold on a room for one run: presence, the document to change, and the run's two version cuts. */
export interface AgentSession {
  readonly doc: Y.Doc
  /** The version cut at the start (the one "Desfazer tudo" goes back to). */
  readonly startVersion: number | undefined
  /** Shows the agent at `target` before a change (`action` is a short verb the UI words). */
  present(target: string, action: string): void
  clear(): void
  /** Ends the run: clears the presence, cuts the end version and lets the room go when it is empty. */
  finish: Effect.Effect<number | undefined>
}

interface Member {
  readonly conn: Conn
  readonly who: Principal
  writable: boolean
  readonly clientIds: Set<number>
  second: number // the one-second window the frames are counted in
  frames: number
}

const hueOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
const CURSOR_MAX_CHARS = 4096

class Room {
  readonly doc = new Y.Doc()
  readonly awareness = new awarenessProtocol.Awareness(this.doc)
  readonly members = new Set<Member>()
  readonly agents = new Set<AgentHold>()
  dirty = false
  dirtySince: number | undefined // when the oldest unsaved change was made
  readonly cutting = Semaphore.makeUnsafe(1) // one version at a time, so whoever waits for it sees it saved
  closing: Deferred.Deferred<void> | undefined
  lastWriter: Principal | undefined
  pending = 0 // rows since the last compaction
  lastRow = 0
  idle: Fiber.Fiber<void> | undefined // the fiber that cuts a version after a quiet spell
  readonly lock = Semaphore.makeUnsafe(1) // the saved rows keep the order of the updates: one writer at a time, in the order they were asked
  constructor(readonly id: string, readonly kind: EditableKind) {
    this.awareness.setLocalState(null) // the server is not a participant
  }
}
interface AgentHold { readonly who: Principal }

/** Rooms that live as long as `scope`: closing it interrupts every fiber a room started (the idle cuts, the row writes). */
export const makeRooms = (deps: RoomsDeps): Effect.Effect<Rooms, never, Scope.Scope> =>
  Effect.gen(function* () {
    // The doors Yjs and the sockets knock on are synchronous: what they start runs as a fiber of the scope.
    const fork = yield* scopedFork
    return new Rooms(deps, fork)
  })

export class Rooms {
  private readonly rooms = new Map<string, Deferred.Deferred<Room, LiveIo>>()
  constructor(private readonly deps: RoomsDeps, private readonly fork: <A>(work: Effect.Effect<A>) => Fiber.Fiber<A>) {}

  /** The rooms that are open (tests, and the access re-check). */
  get open(): number {
    return this.rooms.size
  }

  private reach(who: Principal, artifactId: string) {
    return Effect.all([this.deps.kindOf(artifactId), this.deps.level(who, artifactId)], { concurrency: "unbounded" })
  }

  /** Whether the principal may open this room at all (for a route to answer 404 before it upgrades). */
  canJoin(who: Principal, artifactId: string): Effect.Effect<boolean, LiveIo> {
    return Effect.map(this.reach(who, artifactId), ([kind, level]) => kind !== undefined && level !== "none")
  }

  join(who: Principal, artifactId: string, conn: Conn): Effect.Effect<Joined | undefined, LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const [kind, level] = yield* this.reach(who, artifactId)
      if (!kind || level === "none") return undefined
      // The identity is known before the first frame goes out: a join that fails for it has told the socket nothing.
      const [room, identity] = yield* Effect.all([this.room(artifactId, kind), this.deps.identity(who)], { concurrency: "unbounded" })
      const member: Member = { conn, who, writable: level === "edit", clientIds: new Set(), second: 0, frames: 0 }
      room.members.add(member)
      conn.send(accessFrame(member.writable))
      conn.send(syncStep1(room.doc))
      const ids = [...room.awareness.getStates().keys()]
      if (ids.length) conn.send(awarenessFrame(awarenessProtocol.encodeAwarenessUpdate(room.awareness, ids)))
      const joined: Joined = {
        receive: (frame) => this.receive(room, member, identity.name, frame),
        leave: Effect.suspend(() => {
          if (!room.members.delete(member)) return Effect.void
          awarenessProtocol.removeAwarenessStates(room.awareness, [...member.clientIds], "leave")
          return this.maybeUnload(room)
        })
      }
      return joined
    })
  }

  /**
   * Asks the access check again for every open socket: a lost right closes it, a lost edit right makes it read-only.
   * Whatever goes wrong in one room is logged: the others are asked all the same, and so is every later change.
   */
  recheck: Effect.Effect<void> = Effect.suspend(() =>
    Effect.forEach(
      [...this.rooms.values()],
      (pending) =>
        Effect.gen({ self: this }, function* () {
          const found = yield* Effect.option(Deferred.await(pending))
          if (Option.isNone(found)) return
          const room = found.value
          const members = [...room.members]
          const levels = yield* Effect.forEach(members, (m) => this.deps.level(m.who, room.id), { concurrency: "unbounded" })
          for (const [i, m] of members.entries()) {
            const level = levels[i]!
            if (!room.members.has(m)) continue // it left while the levels were asked
            if (level === "none") {
              room.members.delete(m)
              awarenessProtocol.removeAwarenessStates(room.awareness, [...m.clientIds], "access")
              m.conn.close(CLOSE.gone)
            } else if ((level === "edit") !== m.writable) {
              m.writable = level === "edit"
              m.conn.send(accessFrame(m.writable))
            }
          }
          yield* this.maybeUnload(room)
        }).pipe(Effect.catchCause((cause) => Effect.logWarning("live: could not re-check the sockets of a room", cause))),
      { discard: true }
    )
  )

  /** An agent working on an artifact: needs edit access, holds the room open, and cuts a version at each end of the run. */
  agent(who: Principal, artifactId: string, runId: string): Effect.Effect<AgentSession, LiveDenied | LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const kind = yield* this.deps.kindOf(artifactId)
      if (!kind || (yield* this.deps.level(who, artifactId)) !== "edit") return yield* new LiveDenied()
      const room = yield* this.room(artifactId, kind)
      const hold: AgentHold = { who }
      room.agents.add(hold)
      room.lastWriter = who
      // The agent has a client id of its own in the room's awareness, through a private awareness that is forwarded.
      const own = new awarenessProtocol.Awareness(new Y.Doc())
      const forward = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === "forward") return
        awarenessProtocol.applyAwarenessUpdate(room.awareness, awarenessProtocol.encodeAwarenessUpdate(own, [...added, ...updated, ...removed]), "agent")
      }
      own.on("update", forward)
      const release = Effect.suspend(() => {
        own.setLocalState(null)
        own.off("update", forward)
        room.agents.delete(hold)
        return this.maybeUnload(room)
      })
      // A hold that cannot be finished (the identity or the first cut failed) is let go, so the room can unload.
      return yield* Effect.gen({ self: this }, function* () {
        const identity = yield* this.deps.identity(who)
        const base = { kind: "agent" as const, id: who.id, name: identity.name ?? who.id, hue: hueOf(who.id) }
        own.setLocalState(base)
        // A person's program (spec 064) opens the room at each call: a version only when something is unsaved, never a copy of the last.
        const cut = Effect.suspend(() => (who.type === "person" && !room.dirty ? Effect.succeed(undefined) : this.cut(room, who, runId)))
        const startVersion = yield* cut
        let done = false
        const session: AgentSession = {
          doc: room.doc,
          startVersion,
          present: (target, action) => own.setLocalState({ ...base, working: { target, action, since: Date.now() } }),
          clear: () => own.setLocalState(base),
          finish: Effect.suspend(() => {
            if (done) return Effect.succeed(undefined)
            done = true
            own.setLocalState(null)
            own.off("update", forward)
            return cut.pipe(
              Effect.tap(() => Effect.sync(() => room.agents.delete(hold))),
              Effect.tap(() => this.maybeUnload(room))
            )
          })
        }
        return session
      }).pipe(Effect.onError(() => release))
    })
  }

  /**
   * A read-only hold on a room for an agent that only looks (view access is enough). The room stays loaded until `release`.
   * The doc must not be changed through it: writes go through `agent`.
   */
  reader(who: Principal, artifactId: string): Effect.Effect<{ readonly doc: Y.Doc; readonly release: Effect.Effect<void> }, LiveDenied | LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const kind = yield* this.deps.kindOf(artifactId)
      if (!kind || (yield* this.deps.level(who, artifactId)) === "none") return yield* new LiveDenied()
      const room = yield* this.room(artifactId, kind)
      const hold: AgentHold = { who }
      room.agents.add(hold)
      return {
        doc: room.doc,
        release: Effect.suspend(() => (room.agents.delete(hold) ? this.maybeUnload(room) : Effect.void))
      }
    })
  }

  /**
   * Puts a saved version into the artifact's live state (a restore or an import): in an open room every client sees it
   * now; with no one connected the room is loaded for the moment so the stored state changes too. The caller already
   * saved the version, so the room is not marked as having unsaved changes.
   */
  restore(who: Principal, artifactId: string, bytes: Uint8Array): Effect.Effect<void, LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const kind = yield* this.deps.kindOf(artifactId)
      if (!kind) return
      const room = yield* this.room(artifactId, kind)
      const hold: AgentHold = { who }
      room.agents.add(hold)
      yield* Effect.gen({ self: this }, function* () {
        yield* this.deps.fromSnapshot(kind, room.doc, bytes, who)
        yield* this.barrier(room) // the rows are written in order
        this.clearIdle(room)
        room.dirty = false
        room.dirtySince = undefined
      }).pipe(
        Effect.ensuring(
          Effect.suspend(() => {
            room.agents.delete(hold)
            return this.maybeUnload(room)
          })
        )
      )
    })
  }

  /**
   * Saves what an open room has not saved yet, for a caller about to replace its content: unlike the other cuts it
   * fails when the version cannot be saved, and the caller must then leave the content alone.
   */
  save(artifactId: string): Effect.Effect<void, LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const pending = this.rooms.get(artifactId)
      if (!pending) return
      const room = yield* Deferred.await(pending)
      if (room.closing) yield* Deferred.await(room.closing)
      this.clearIdle(room)
      yield* room.cutting.withPermits(1)(Effect.suspend(() => (room.dirty ? this.commit(room, room.lastWriter, undefined, true) : Effect.succeed(undefined))))
    })
  }

  /** Cuts every dirty room now and compacts it (shutdown, tests). */
  flush: Effect.Effect<void> = Effect.suspend(() =>
    Effect.forEach(
      [...this.rooms.values()],
      (pending) =>
        Effect.flatMap(Effect.option(Deferred.await(pending)), (room) => (Option.isSome(room) ? this.settle(room.value) : Effect.void)),
      { discard: true }
    )
  )

  // ---- loading and unloading ----

  private room(id: string, kind: EditableKind): Effect.Effect<Room, LiveIo> {
    return Effect.suspend(() => {
      const existing = this.rooms.get(id)
      if (existing) {
        return Effect.flatMap(Deferred.await(existing), (r) => (r.closing ? Deferred.await(r.closing).pipe(Effect.andThen(this.room(id, kind))) : Effect.succeed(r)))
      }
      // The load is a fiber of its own: a caller that goes away does not leave the others waiting on it.
      const loading = Deferred.makeUnsafe<Room, LiveIo>()
      this.rooms.set(id, loading)
      this.fork(
        Effect.exit(this.load(id, kind)).pipe(
          Effect.tap((exit) => Effect.sync(() => void (Exit.isFailure(exit) && this.rooms.delete(id)))),
          Effect.flatMap((exit) => Deferred.done(loading, exit))
        )
      )
      return Deferred.await(loading)
    })
  }

  private load(id: string, kind: EditableKind): Effect.Effect<Room, LiveIo> {
    return Effect.gen({ self: this }, function* () {
      const room = new Room(id, kind)
      const saved = yield* this.deps.load(id)
      if (saved.state) Y.applyUpdate(room.doc, saved.state, "load")
      for (const row of saved.updates) {
        Y.applyUpdate(room.doc, row.update, "load")
        room.lastRow = Math.max(room.lastRow, row.id)
      }
      room.pending = saved.updates.length
      if (!saved.state && saved.updates.length === 0) {
        const first = this.deps.empty(kind)
        if (first.length) Y.applyUpdate(room.doc, first, "load")
        // An artifact that was made from a saved version (a copy) starts from it, never from the empty document.
        const made = yield* this.deps.current(id)
        if (made) yield* this.deps.fromSnapshot(kind, room.doc, made.bytes, made.by)
        if (first.length || made) {
          room.lastRow = yield* this.deps.append(id, made ? Y.encodeStateAsUpdate(room.doc) : first)
          room.pending = 1
        }
      }
      room.doc.on("update", (update: Uint8Array, origin: unknown) => this.changed(room, update, origin))
      room.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        const frame = awarenessFrame(awarenessProtocol.encodeAwarenessUpdate(room.awareness, [...added, ...updated, ...removed]))
        for (const m of room.members) if (m !== origin) m.conn.send(frame)
      })
      return room
    })
  }

  private changed(room: Room, update: Uint8Array, origin: unknown) {
    if (origin === "load") return
    room.dirty = true
    if (typeof origin === "object" && origin && "who" in origin) room.lastWriter = (origin as Member).who
    const frame = syncUpdate(update)
    for (const m of room.members) if (m !== origin) m.conn.send(frame)
    // The saved rows keep the order of the updates: one writer at a time per room.
    this.fork(room.lock.withPermits(1)(this.store(room, update)).pipe(Effect.catch((e) => this.warn(`live: could not save an update of ${room.id}`, e))))
    this.clearIdle(room)
    // After a quiet spell the room cuts a version, and while the changes don't stop, every maxDirtyMs; a fiber of the
    // scope, so closing it never leaves a timer behind.
    room.dirtySince ??= Date.now()
    room.idle = this.fork(
      Effect.sleep(Math.max(0, Math.min(this.deps.idleMs, room.dirtySince + this.deps.maxDirtyMs - Date.now()))).pipe(
        Effect.andThen(
          Effect.suspend(() => {
            room.idle = undefined
            return this.settle(room, false)
          })
        )
      )
    )
  }

  private clearIdle(room: Room) {
    room.idle?.interruptUnsafe()
    room.idle = undefined
  }

  private warn(message: string, error: unknown) {
    return Effect.logWarning(message, error)
  }

  private store(room: Room, update: Uint8Array) {
    return Effect.gen({ self: this }, function* () {
      room.lastRow = yield* this.deps.append(room.id, update)
      if (++room.pending >= this.deps.compactEvery) yield* this.compact(room)
    })
  }

  private compact(room: Room) {
    return Effect.gen({ self: this }, function* () {
      yield* this.deps.compact(room.id, Y.encodeStateAsUpdate(room.doc), room.lastRow)
      room.pending = 0
    })
  }

  /** Resolves once every row asked before this call is written. */
  private barrier(room: Room) {
    return room.lock.withPermits(1)(Effect.void)
  }

  /** A version when the room has unsaved changes, then the rows folded into one state. */
  private settle(room: Room, compact = true): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      this.clearIdle(room)
      yield* this.barrier(room)
      if (room.dirty) yield* this.cut(room, room.lastWriter)
      if (compact && room.pending > 0) yield* this.compact(room).pipe(Effect.catch((e) => this.warn(`live: could not compact ${room.id}`, e)))
    })
  }

  private cut(room: Room, by: Principal | undefined, runId?: string): Effect.Effect<number | undefined> {
    return room.cutting.withPermits(1)(this.commit(room, by, runId)).pipe(
      Effect.catch((e) => Effect.as(this.warn(`live: could not save a version of ${room.id}`, e), undefined))
    )
  }

  /** `cut` without the lock and with the failure left to the caller; the room stays unsaved when it fails. */
  private commit(room: Room, by: Principal | undefined, runId?: string, keep?: boolean): Effect.Effect<number | undefined, LiveIo> {
    return Effect.suspend(() => {
      if (!by) return Effect.succeed(undefined)
      room.dirty = false
      room.dirtySince = undefined
      return this.barrier(room).pipe(
        Effect.andThen(this.deps.cut(room.id, room.kind, room.doc, by, runId, keep)),
        Effect.tapError(() => Effect.sync(() => { room.dirty = true }))
      )
    })
  }

  private maybeUnload(room: Room): Effect.Effect<void> {
    return Effect.suspend(() => {
      if (room.members.size > 0 || room.agents.size > 0 || room.closing) return Effect.void
      const closing = Deferred.makeUnsafe<void>()
      room.closing = closing
      return this.settle(room).pipe(
        Effect.ensuring(
          Effect.suspend(() => {
            room.awareness.destroy()
            room.doc.destroy()
            this.rooms.delete(room.id)
            return Deferred.succeed(closing, undefined)
          })
        )
      )
    })
  }

  // ---- frames in ----

  private tooMuch(room: Room, member: Member) {
    room.members.delete(member)
    member.conn.close(CLOSE.tooMuch)
    this.fork(this.maybeUnload(room))
  }

  private receive(room: Room, member: Member, name: string | undefined, frame: Uint8Array) {
    const now = Math.floor(Date.now() / 1000)
    if (member.second !== now) [member.second, member.frames] = [now, 0]
    if (++member.frames > LIVE_LIMITS.framesPerSecond || frame.byteLength > LIVE_LIMITS.writeBytes) return this.tooMuch(room, member)
    const msg = parse(frame, room.doc)
    if (msg.t === "bad") {
      room.members.delete(member)
      member.conn.close(CLOSE.badFrame)
      this.fork(this.maybeUnload(room))
      return
    }
    if (msg.t === "step1") return member.conn.send(msg.reply)
    if (msg.t === "write") {
      if (!member.writable) return // a read-only socket syncs down, never up
      try {
        Y.applyUpdate(room.doc, msg.update, member)
      } catch (e) {
        this.fork(this.warn(`live: a bad update on ${room.id}`, e))
        member.conn.close(CLOSE.badFrame)
      }
      return
    }
    if (msg.update.byteLength > LIVE_LIMITS.awarenessBytes) return this.tooMuch(room, member)
    this.takeAwareness(room, member, name, msg.update)
  }

  private takeAwareness(room: Room, member: Member, name: string | undefined, update: Uint8Array) {
    let entries: ReturnType<typeof readAwareness>
    try {
      entries = readAwareness(update)
    } catch (e) {
      this.fork(this.warn(`live: a bad awareness frame on ${room.id}`, e))
      return member.conn.close(CLOSE.badFrame)
    }
    if (entries.length > LIVE_LIMITS.awarenessIds) return this.tooMuch(room, member)
    // A client id is claimed once: ids another socket or an agent already shows are not this socket's to change.
    const states = room.awareness.getStates()
    const clean = entries
      .filter((x) => member.clientIds.has(x.clientId) || !states.has(x.clientId))
      .map((x) => ({ ...x, state: this.identified(x.state, member, name) }))
    if (member.clientIds.size + clean.filter((x) => !member.clientIds.has(x.clientId)).length > LIVE_LIMITS.awarenessIds) return this.tooMuch(room, member)
    for (const x of clean) member.clientIds.add(x.clientId)
    if (clean.length) awarenessProtocol.applyAwarenessUpdate(room.awareness, writeAwareness(clean), member)
  }

  /** The state a socket may show: its own identity, a hue, a cursor and a selection of a sane size. Never `working`. */
  private identified(state: unknown, member: Member, name: string | undefined): unknown {
    if (state === null || typeof state !== "object") return null
    const s = state as { name?: unknown; hue?: unknown; cursor?: unknown; selection?: unknown }
    const hue = typeof s.hue === "number" && s.hue >= 0 && s.hue <= 360 ? s.hue : hueOf(member.who.id)
    const small = (v: unknown) => v !== undefined && JSON.stringify(v).length <= CURSOR_MAX_CHARS
    return {
      kind: member.who.type === "agent" ? "agent" : "person",
      id: member.who.id,
      name: name ?? (typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 80) : member.who.id),
      hue,
      ...(small(s.cursor) && { cursor: s.cursor }),
      ...(small(s.selection) && { selection: s.selection })
    }
  }
}


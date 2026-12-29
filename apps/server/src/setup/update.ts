// The wizard's update: the new version is fetched while the old one still serves, then the old one is set aside whole
// (the program or container, its settings, a copy of the database) until the new one answers. When it doesn't, or the
// person leaves halfway (Ctrl+C, a dropped connection), the old one comes back as it was: from the moment Zorel stops,
// putting it back can't be skipped. Nothing new was served meanwhile, so putting the database back loses nothing.
// Never two versions at once: both would write the same SQLite file. After an update that worked, the old one stays
// aside until the next, so the person may still go back to it (`revert`), with the database of that moment.
// What the swap has done so far is written down (JOURNAL), so one cut by a power loss is undone at the next boot (`undoCut`).
import { Cause, Effect, Exit, FileSystem } from "effect"
import { lstatSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { CONTAINER, DATA, ETC, type Installed, type Method, OPT, UNIT, VOLUME } from "./plan"
import { logsCommand, Machine, SetupFailed } from "./system"

const OLD = `${OPT}.old`
const OLD_CONTAINER = `${CONTAINER}-old`
const ENV = join(ETC, "zorel.env")
const RESTART: Record<Method, string[]> = { direct: ["systemctl", "start", "zorel"], docker: ["docker", "start", CONTAINER] }
const STOP: Record<Method, string[]> = { direct: ["systemctl", "stop", "zorel"], docker: ["docker", "stop", "-t", "30", CONTAINER] }

const asFailure = <A, R>(work: Effect.Effect<A, { readonly message: string }, R>) => Effect.mapError(work, (e) => new SetupFailed({ reason: e.message }))

// How each way of installing sets the working version aside, starts the new one, and puts the old one back.
const makeWays = Effect.gen(function* () {
  const { run, must, placeProgram, startDirect, ownEnv, runContainer, dropContainer } = yield* Machine
  const fs = yield* FileSystem.FileSystem
  const remove = (p: string) => asFailure(fs.remove(p, { recursive: true, force: true }))
  const rename = (a: string, b: string) => asFailure(fs.rename(a, b))
  const copy = (a: string, b: string) => asFailure(fs.copyFile(a, b))
  const exists = (p: string) => asFailure(fs.exists(p))
  const isContainer = (name: string) => Effect.map(run(["docker", "inspect", name]), (r) => r.ok)

  const direct = {
    dataDir: Effect.succeed(DATA),
    kept: exists(OLD),
    makeRoom: Effect.gen(function* () {
      // An update cut short (a power loss) left the working version aside: it is the one to keep.
      if (!(yield* exists(OPT)) && (yield* exists(OLD))) yield* rename(OLD, OPT)
      yield* remove(OLD)
    }),
    setAside: Effect.gen(function* () {
      yield* must(STOP.direct)
      // The old program starts with its own settings: a new one may name what it doesn't have. With it before it moves:
      // a version set aside is always a whole one.
      yield* copy(ENV, join(OPT, "zorel.env"))
      yield* copy(UNIT, join(OPT, "zorel.service"))
      yield* rename(OPT, OLD)
    }),
    start: (i: Installed) => Effect.andThen(placeProgram(OLD), startDirect(i.url, i.language)),
    putBack: Effect.gen(function* () {
      yield* run(STOP.direct)
      if (yield* exists(OLD)) {
        yield* remove(OPT)
        yield* rename(OLD, OPT)
        if (yield* exists(join(OPT, "zorel.env"))) yield* Effect.andThen(rename(join(OPT, "zorel.env"), ENV), ownEnv)
        if (yield* exists(join(OPT, "zorel.service"))) yield* copy(join(OPT, "zorel.service"), UNIT)
      }
      yield* must(["systemctl", "daemon-reload"])
    }),
    dropOld: remove(OLD)
  }
  const docker = {
    // The volume's folder on this machine: the same copy works for both ways.
    dataDir: Effect.map(must(["docker", "volume", "inspect", "-f", "{{.Mountpoint}}", VOLUME]), (out) => out.trim()),
    kept: isContainer(OLD_CONTAINER),
    makeRoom: Effect.gen(function* () {
      // As above: cut short, the working container may only be there under its old name.
      if (yield* isContainer(CONTAINER)) yield* dropContainer(OLD_CONTAINER)
      else yield* must(["docker", "rename", OLD_CONTAINER, CONTAINER])
    }),
    setAside: Effect.andThen(must(STOP.docker), must(["docker", "rename", CONTAINER, OLD_CONTAINER])),
    start: (i: Installed) => runContainer(i.url, i.image, i.language, OLD_CONTAINER),
    putBack: Effect.gen(function* () {
      if (!(yield* isContainer(OLD_CONTAINER))) return
      yield* dropContainer(CONTAINER)
      yield* must(["docker", "rename", OLD_CONTAINER, CONTAINER])
    }),
    dropOld: dropContainer(OLD_CONTAINER)
  }
  return { direct, docker } satisfies Record<Method, unknown>
})

const isDb = (f: string) => f.startsWith("zorel.db")
/** The database's files (its WAL too) from one folder to another, replacing what is there. The server must be stopped. */
export const copyDb = Effect.fn("setup.copyDb")(function* (from: string, to: string) {
  const fs = yield* FileSystem.FileSystem
  yield* fs.makeDirectory(to, { recursive: true, mode: 0o700 })
  // Root copies here from a folder the server (and what runs as its user) writes: a link would lead it to another file.
  yield* Effect.try({
    try: () => {
      for (const dir of [from, to]) if (!lstatSync(dir).isDirectory()) throw new Error(`${dir} is not a folder`)
      for (const f of readdirSync(from).filter(isDb)) if (!lstatSync(join(from, f)).isFile()) throw new Error(`${join(from, f)} is not a file`)
    },
    catch: (e) => new SetupFailed({ reason: e instanceof Error ? e.message : String(e) })
  })
  for (const f of (yield* fs.readDirectory(to)).filter(isDb)) yield* fs.remove(join(to, f))
  for (const f of (yield* fs.readDirectory(from)).filter(isDb)) {
    const file = yield* fs.stat(join(from, f))
    yield* fs.copyFile(join(from, f), join(to, f))
    // As it was: the server that opens it isn't root.
    if (file.uid._tag === "Some" && file.gid._tag === "Some") yield* fs.chown(join(to, f), file.uid.value, file.gid.value)
    yield* fs.chmod(join(to, f), file.mode & 0o777)
  }
}, asFailure)

const placesOf = (backup: string) => ({
  before: join(backup, "before-update"), // the database as the version set aside left it
  after: join(backup, "before-going-back"), // what was there when the person went back
  journal: join(backup, "swapping") // only while a swap is under way
})

/** Puts the version set aside back in its place and starts it; with its database when the new one may have written to it. */
const putBack = Effect.fnUntraced(function* (method: Method, copied: boolean) {
  const fs = yield* FileSystem.FileSystem
  const { run, must, waitUp, backup } = yield* Machine
  const way = (yield* makeWays)[method]
  const { before, journal } = placesOf(backup)
  yield* way.putBack
  if (copied) yield* copyDb(before, yield* way.dataDir)
  yield* run(["sync"])
  yield* asFailure(fs.remove(journal, { force: true })) // before it runs: what it writes from here on is never undone
  yield* must(RESTART[method])
  if (!(yield* waitUp(90))) return yield* new SetupFailed({ reason: logsCommand(method) })
})

/** An update the machine's own stop cut halfway (a power loss): the version before it comes back. False: there was none. */
export const undoCut = Effect.fn("setup.undoCut")(function* (method: Method) {
  const fs = yield* FileSystem.FileSystem
  const { journal } = placesOf((yield* Machine).backup)
  if (!(yield* asFailure(fs.exists(journal)))) return false
  yield* putBack(method, (yield* asFailure(fs.readFileString(journal))) === "copied")
  return true
}, Effect.uninterruptible)

/** How an update ended: the new version in its place, or the old one back, because the person left or with what the new one said. */
export type Updated = { readonly ok: true } | { readonly ok: false; readonly left: boolean; readonly reason: string }

/** Swaps to the version already fetched (the unpacked program, or the pulled image). `leaving` ends when the person asks to leave. */
export const update = Effect.fn("setup.update")(function* (i: Installed, leaving: Effect.Effect<void> = Effect.never) {
  const fs = yield* FileSystem.FileSystem
  const { run, waitUp, lastLogs, backup } = yield* Machine
  yield* undoCut(i.method)
  const way = (yield* makeWays)[i.method]
  const { before, journal } = placesOf(backup)
  const data = yield* way.dataDir
  let copied = false
  // Whole or not there, and on the disk, with the copies it speaks of, before the next step: the power may go at any of them.
  const note = (done: "aside" | "copied") => Effect.andThen(asFailure(Effect.andThen(fs.writeFileString(`${journal}.new`, done), fs.rename(`${journal}.new`, journal))), run(["sync"]))

  // Outside the swap: a version set aside that is half removed must never be what comes back.
  yield* way.makeRoom
  yield* asFailure(fs.makeDirectory(backup, { recursive: true, mode: 0o700 }))
  const swap = Effect.gen(function* () {
    yield* note("aside")
    yield* way.setAside
    yield* copyDb(data, before)
    yield* note("copied")
    copied = true
    yield* way.start(i)
    if (!(yield* waitUp(180, i.method))) return yield* new SetupFailed({ reason: yield* lastLogs(i.method) })
    yield* asFailure(fs.remove(journal, { force: true }))
  })
  // Only the swap can be left halfway; what follows it always runs to its end.
  return yield* Effect.uninterruptibleMask((leavable) =>
    Effect.gen(function* (): Effect.fn.Return<Updated, SetupFailed, FileSystem.FileSystem | Machine> {
      const end = yield* Effect.exit(leavable(Effect.raceFirst(Effect.as(swap, "done" as const), Effect.as(leaving, "left" as const))))
      if (Exit.isSuccess(end) && end.value === "done") return { ok: true }
      yield* putBack(i.method, copied)
      const why = Exit.isFailure(end) ? Cause.squash(end.cause) : undefined
      return { ok: false, left: Exit.isSuccess(end), reason: why instanceof Error ? why.message : String(why ?? "") }
    })
  )
})

/** Whether the version before the last update is still here to go back to. */
export const hasPrevious = Effect.fnUntraced(function* (method: Method) {
  const fs = yield* FileSystem.FileSystem
  const { before } = placesOf((yield* Machine).backup)
  return (yield* asFailure(fs.exists(join(before, "zorel.db")))) && (yield* (yield* makeWays)[method].kept)
})

/** Back to the version before the last update, with its database; today's is kept aside (the folder returned). Once started, it finishes. */
export const revert = Effect.fn("setup.revert")(function* (i: Installed) {
  const { must, backup } = yield* Machine
  const way = (yield* makeWays)[i.method]
  const { before, after } = placesOf(backup)
  const data = yield* way.dataDir
  yield* must(STOP[i.method])
  yield* copyDb(data, after).pipe(Effect.tapError(() => must(RESTART[i.method]))) // before anything is replaced: without it, nothing changes
  yield* way.putBack
  yield* copyDb(before, data)
  yield* must(RESTART[i.method])
  return after
}, Effect.uninterruptible)

/** Zorel is being removed: the version set aside goes with it (and the copies of the data, when the data does). */
export const forgetPrevious = Effect.fnUntraced(function* (method: Method, deleteData: boolean) {
  const fs = yield* FileSystem.FileSystem
  yield* (yield* makeWays)[method].dropOld
  if (deleteData) yield* asFailure(fs.remove((yield* Machine).backup, { recursive: true, force: true }))
})

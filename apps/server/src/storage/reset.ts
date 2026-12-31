// Settings › Storage › Reset Zorel: everything Zorel keeps on this computer goes, and the app opens like a first run.
// This can't be undone, so the rules are strict:
// - Only on this computer, in the desktop app (`isResettable`; main.ts mounts the routes in desktop mode only). A phone is
//   refused by the rule for /api/workspace/ (contracts capabilities.ts); an agent never holds the session secret.
// - Only names Zorel makes in its data folder (`isOurs`). Anything else in there stays, and nothing outside is touched:
//   a link is removed, never followed.
// - Nothing is removed under a running engine. The running one stops its agents and writes the marker; the next start,
//   before the database opens, moves everything aside, takes the secrets out of the keychain and removes the marker.
//   Each step can be repeated, so a start that was cut goes on in the next one. The files set aside are deleted after
//   Zorel is open (gigabytes would hold the start), and again at each start until they are gone.
import { Database } from "bun:sqlite"
import { Data, Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { chmod, lstat, readdir, realpath, rmdir, unlink } from "node:fs/promises"
import { dirname, join } from "node:path"
import { Actor, LOCAL_ACTOR } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { DataDir, DbPath } from "./data-dir"
import { Computers } from "#server/computer/computer"
import { dbPathIn, defaultDataDir } from "./db-location"
import { Store } from "#server/db"
import { PAGES_DIR } from "#server/memory/page-files"
import { Runtime } from "#server/runtime"
import { isShared, namesToForget, Secrets } from "#server/secrets"

const MARKER = "reset-pending.json"
const ASIDE = "reset-old-"

// What Zorel makes at the top of its data folder. reset.test.ts fails when the code names one that isn't here.
const NAMES = new Set([
  "accounts", "agent-work", "artifacts", "attachments", "backups", "browser", "computers", "meeting-models", "models", PAGES_DIR, "runs", "ssh", "thumbs", "tmp", "tools", "trash", "waits", "whatsapp", "workspaces", "worktrees",
  "pricing.json", "usage-history.json", "vault.json", "vault.json.tmp", "vault.key", "import-pending.tar.gz", "import-ready"
])
const DATABASE = /^(zorel|zero)\.db(-wal|-shm|-journal)?$/
export const isOurs = (name: string) => NAMES.has(name) || DATABASE.test(name) || name.startsWith("tools-")
const isResets = (name: string) => name === MARKER || name === `${MARKER}.tmp` || name.startsWith(ASIDE)
const SYSTEMS = new Set([".DS_Store", ".localized", "Thumbs.db", "desktop.ini"]) // a file manager leaves these anywhere

/** The data is split between its place and what was set aside: Zorel must not make a database now. */
export class ResetHalfway extends Data.TaggedError("ResetHalfway")<{ readonly message: string }> {}

const Marker = Schema.Struct({
  dataDir: Schema.String, // the folder it was asked for: a copy of the folder elsewhere isn't erased by it
  secrets: Schema.Array(Schema.String) // names in the keychain, never values
})
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const real = (path: string) => (existsSync(path) ? realpathSync(path) : path)

/**
 * Whether this engine may reset: a desktop's own (started by the app, which opens again after), never a server, with its
 * database in its data folder. A folder other than the default one must hold nothing but Zorel's: ZOREL_HOME can name any
 * folder, and in the person's own a "backups" or a "tools" may be theirs.
 */
export function isResettable(dataDir: string, dbPath: string, env: Readonly<Record<string, string | undefined>> = process.env, home = defaultDataDir()): boolean {
  if (env.ZOREL_SERVER === "1" || !env.ZOREL_PARENT_PID || real(dirname(dbPath)) !== real(dataDir)) return false
  return real(dataDir) === real(home) || readdirSync(dataDir).every((name) => isOurs(name) || isResets(name) || SYSTEMS.has(name))
}

/** The working copies (git worktrees) kept in the data folder: they may hold work nobody committed. */
export function copiesIn(dataDir: string): number {
  const inside = (dir: string) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)) : [])
  return inside(join(dataDir, "worktrees")).flatMap(inside).length
}

/** From here the next start erases everything. In one step: a marker cut short is never read. */
export function askForReset(dataDir: string, secrets: ReadonlyArray<string>) {
  const tmp = join(dataDir, `${MARKER}.tmp`)
  writeFileSync(tmp, JSON.stringify({ dataDir: real(dataDir), secrets: [...secrets] } satisfies typeof Marker.Type), { mode: 0o600, flush: true })
  renameSync(tmp, join(dataDir, MARKER))
}

// Another process has the database open: in WAL mode, every connection keeps the journal mode from changing. Any other
// error (a damaged file) is no reason to wait: nobody can be using it.
function isOpen(path: string): boolean {
  if (!existsSync(path)) return false
  let db: Database | undefined
  try {
    db = new Database(path, { readwrite: true, create: false })
    db.run("PRAGMA busy_timeout = 0")
    db.run("PRAGMA journal_mode = DELETE")
    return false
  } catch (e) {
    return String((e as { code?: unknown }).code).startsWith("SQLITE_BUSY")
  } finally {
    db?.close()
  }
}

interface ApplyOptions {
  /** Takes one name out of the keychain (secrets.ts forgetInKeychain; a fake in the tests). */
  readonly forget: (name: string) => Promise<unknown>
  /** The usual data folder: when it is another one and in use, the secrets every folder shares stay. */
  readonly home?: string
  /** How long the engine that asked has to let go of the files. */
  readonly patience?: number
}

const EVERY = 200
// Again while it fails, for as long as there is patience.
const insisting = Effect.fnUntraced(function* (patience: number, done: () => boolean) {
  const until = Date.now() + patience
  while (!done()) {
    if (Date.now() >= until) return false
    yield* Effect.sleep(EVERY)
  }
  return true
})

/** At start, before the database opens. True when a reset was carried out (this one, or one the last start was cut in). */
export const applyPendingReset = Effect.fn("workspace.applyReset")(function* (dataDir: string, { forget, home = defaultDataDir(), patience = 15_000 }: ApplyOptions) {
  const file = join(dataDir, MARKER)
  if (!existsSync(file)) return false
  const drop = (why: string) => Effect.sync(() => {
    console.error(`reset: not done, nothing was erased: ${why}`)
    rmSync(file, { force: true })
    return false
  })
  const marker = yield* Effect.option(Effect.flatMap(Effect.try(() => readFileSync(file, "utf8")), Schema.decodeUnknownEffect(Schema.fromJsonString(Marker))))
  if (marker._tag === "None") return yield* drop("its marker can't be read")
  if (marker.value.dataDir !== real(dataDir)) return yield* drop(`it was asked for ${marker.value.dataDir}`)
  const databases = ["zorel.db", "zero.db"].map((name) => join(dataDir, name))
  // The database is the first to be moved: while it is there, everything is.
  if (!(yield* insisting(patience, () => !databases.some(isOpen)))) return yield* drop("another Zorel has the database open")

  const aside = join(dataDir, `${ASIDE}${Date.now()}`)
  // zorel.db before its -wal: what is left without it is never taken for a database.
  const names = readdirSync(dataDir).filter(isOurs).sort((a, b) => Number(DATABASE.test(b)) - Number(DATABASE.test(a)) || a.localeCompare(b))
  if (names.length) mkdirSync(aside, { recursive: true, mode: 0o700 })
  for (const name of names) {
    let why = ""
    const moved = yield* insisting(patience, () => {
      try {
        renameSync(join(dataDir, name), join(aside, name)) // a link moves as a link
        return true
      } catch (e) {
        why = reasonOf(e)
        return false
      }
    })
    if (!moved) return yield* new ResetHalfway({ message: `the reset couldn't finish: ${join(dataDir, name)} can't be moved (${why}). Close what is using it and open Zorel again.` })
  }

  // One per computer, not per folder: a test folder's reset must not sign the person's own Zorel out.
  const others = real(home) !== real(dataDir) && existsSync(dbPathIn(home))
  yield* Effect.forEach(
    marker.value.secrets.filter((name) => !others || !isShared(name)),
    (name) => Effect.tryPromise(() => forget(name)).pipe(Effect.timeout("10 seconds"), Effect.catch((e) => Effect.sync(() => console.error("reset: a secret stayed in the system keychain:", name, reasonOf(e))))),
    { concurrency: "unbounded", discard: true }
  )
  rmSync(file, { force: true })
  return true
})

// Deletes a path without ever leaving it: a link (a junction too: its real path is another) goes as a link, and another
// disk mounted inside stays. A folder without write permission is given it; a file never is, because a hard link shares
// its mode with a file elsewhere.
async function erase(path: string, disk: number): Promise<void> {
  const info = await lstat(path)
  if (!info.isDirectory() || (await realpath(path)) !== path) return unlink(path)
  if (info.dev !== disk) throw new Error(`${path} is on another disk`)
  await chmod(path, 0o700)
  for (const name of await readdir(path)) await erase(join(path, name), disk).catch((e) => console.error("reset: not deleted yet:", reasonOf(e)))
  await rmdir(path)
}

/** Deletes what resets set aside. What can't go now is tried again at the next start. */
export async function sweepReset(dataDir: string): Promise<void> {
  try {
    const root = await realpath(dataDir)
    const { dev } = await lstat(root)
    for (const name of await readdir(root)) if (name.startsWith(ASIDE)) await erase(join(root, name), dev).catch((e) => console.error("reset: not deleted yet:", reasonOf(e)))
  } catch (e) {
    console.error("reset: couldn't look for what was set aside:", reasonOf(e))
  }
}

// Everything at work stops, and what lives outside the data folder but is Zorel's goes: the agents' containers and the
// sign-ins of the accounts added in Zorel (their CLI may keep them in the keychain). Never an account without a folder of
// its own: that one is the CLI's own login, the person's.
const letGo = Effect.gen(function* () {
  const [store, runtime, accounts, computers, dataDir] = [yield* Store, yield* Runtime, yield* Accounts, yield* Computers, yield* DataDir]
  yield* runtime.setPaused(true) // the running turns stop and no other starts
  yield* Effect.forEach(yield* store.chatAccessAll(), (c) => runtime.forget(c.id), { concurrency: 8, discard: true })
  const machines = existsSync(join(dataDir, "computers")) ? readdirSync(join(dataDir, "computers"), { withFileTypes: true }).filter((e) => e.isDirectory()) : []
  const added = (yield* store.accounts()).filter((a) => a.home !== null)
  yield* Effect.all([
    Effect.forEach(machines, (m) => Effect.ignore(computers.erase(m.name), { log: "Warn" }), { concurrency: 4, discard: true }),
    Effect.forEach(added, (a) => accounts.remove(a.id), { concurrency: 4, discard: true }) // a default one answers "default" and stays; its folder goes with the rest
  ], { concurrency: "unbounded", discard: true })
}).pipe(Effect.timeout("45 seconds"), Effect.catchCause((cause) => Effect.logWarning("reset: not everything stopped; the restart ends it", cause)))

/** GET: whether this Zorel can be reset, and the working copies that would go. POST: asks for it; the app then restarts. */
export const ResetRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const computers = yield* Computers // from the layers around the routes (main.ts), not from the request
    return HttpRouter.add(
      "*",
      "/api/workspace/reset",
      Effect.gen(function* () {
        const req = yield* HttpServerRequest.HttpServerRequest
        const [me, dataDir, dbPath] = [yield* Actor, yield* DataDir, yield* DbPath]
        if (me.id !== LOCAL_ACTOR.id || me.device || !isResettable(dataDir, dbPath)) return HttpServerResponse.jsonUnsafe({ error: "not_here" }, { status: 404 })
        if (req.method === "GET") return HttpServerResponse.jsonUnsafe({ copies: copiesIn(dataDir) })
        if (req.method !== "POST") return HttpServerResponse.empty({ status: 405 })
        const [store, secrets, runtime] = [yield* Store, yield* Secrets, yield* Runtime]
        const names = yield* namesToForget(store, secrets)
        const paused = runtime.paused()
        // The marker last: until it is there, the next start erases nothing; once it is, it does, whatever happens here.
        yield* letGo.pipe(Effect.provideService(Computers, computers), Effect.andThen(Effect.sync(() => askForReset(dataDir, names))), Effect.onError(() => runtime.setPaused(paused)))
        return HttpServerResponse.jsonUnsafe({ copies: copiesIn(dataDir) })
      }).pipe(Effect.orDie)
    )
  })
)

// Moving a workspace to another computer: export is one .tar.gz with a consistent copy of the database
// (VACUUM INTO), the files it points at (attachments, saved artifacts) and a manifest; import checks such a file, keeps
// it as pending and applies it on the next start, before the database opens (the running one can't be swapped), keeping
// the current data as a backup.
// Never in the file: secrets (API keys, connector sign-ins: they live in the keychain), the CLIs' sign-ins (accounts/),
// restore points (workspaces/), browser profiles and backups. On the new computer you sign in again.
//
// An import is applied whole or not at all, also when Zorel is killed in the middle. Everything is prepared aside, then
// one rename puts it in READY with a list of the moves left (JOURNAL). From there each move is a rename that can be
// repeated: the next start finishes what is missing, and one that fails puts back what was moved.
import { Database } from "bun:sqlite"
import { Data, Effect, FileSystem, Schema } from "effect"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve, sep } from "node:path"
import { PAGES_DIR } from "#server/memory/page-files"

const FORMAT = 1
const PENDING = "import-pending.tar.gz"
const READY = "import-ready"
const JOURNAL = "journal.json"
const WORK = "zorel-import-"
// The folders that go along with the database: its rows name files in them.
const FOLDERS = ["attachments", "artifacts"] as const
export const MAX_IMPORT_BYTES = 2 * 1024 ** 3

export class NotAnExport extends Data.TaggedError("NotAnExport")<{ readonly message: string; readonly cause?: unknown }> {}
export class ExportTooLarge extends Data.TaggedError("ExportTooLarge")<{}> {}
/** The import could not be applied; the data is exactly as it was. */
export class ImportNotApplied extends Data.TaggedError("ImportNotApplied")<{ readonly message: string }> {}
/** Neither finished nor undone: the data is split in two places, so Zorel must not open (and create) a database now. */
export class ImportHalfway extends Data.TaggedError("ImportHalfway")<{ readonly message: string }> {}

const Manifest = Schema.Struct({
  format: Schema.Literal(FORMAT),
  app: Schema.Literal("zorel"),
  exportedAt: Schema.Number,
  dataDir: Schema.String // where it came from: attachment paths are rewritten from this
})
const Journal = Schema.Struct({
  old: Schema.Array(Schema.Struct({ at: Schema.String, kept: Schema.String })),
  incoming: Schema.Array(Schema.Struct({ from: Schema.String, at: Schema.String }))
})
type Journal = typeof Journal.Type

// Every file under a folder, as paths relative to it ("/" separators, as in the archive).
// Dot files included; symlinks neither listed nor followed.
const filesUnder = (root: string): string[] => (existsSync(root) ? [...new Bun.Glob("**").scanSync({ cwd: root, dot: true })].map((f) => f.split(sep).join("/")) : [])

// One use of a database file, closed whatever happens; never creates it.
const withDatabase = <A>(path: string, use: (db: Database) => A) =>
  Effect.acquireUseRelease(
    Effect.try(() => new Database(path, { readwrite: true, create: false })),
    (db) => Effect.try(() => use(db)),
    (db) => Effect.sync(() => db.close())
  )

// A folder of its own that goes away after; one that won't go is logged (and swept at the next start).
const workFolder = (base: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(base, { recursive: true })
    return yield* Effect.acquireRelease(fs.makeTempDirectory({ directory: base, prefix: WORK }), (dir) =>
      Effect.catch(fs.remove(dir, { recursive: true, force: true }), (e) => Effect.logWarning("transfer: work folder not removed", dir, e.message))
    )
  })

// ponytail: the whole archive is built in memory; stream it if workspaces with gigabytes of attachments show up.
export const exportWorkspace = Effect.fn("workspace.export")(function* (dbPath: string, dataDir: string) {
  const fs = yield* FileSystem.FileSystem
  const dir = yield* workFolder(tmpdir())
  const copy = join(dir, "zorel.db")
  yield* withDatabase(dbPath, (db) => db.run(`VACUUM INTO '${copy.replaceAll("'", "''")}'`)) // writes nothing from a read-only connection
  // Live sign-ins stay here: whoever holds the file must not be able to act as anyone. Overwritten, not only unlinked.
  yield* withDatabase(copy, (db) => {
    db.run("PRAGMA secure_delete = ON")
    for (const table of ["auth_sessions", "auth_verifications"]) if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) db.run(`DELETE FROM ${table}`)
  })
  const files: Record<string, Uint8Array | string> = {
    "manifest.json": JSON.stringify({ format: FORMAT, app: "zorel", exportedAt: Date.now(), dataDir } satisfies typeof Manifest.Type),
    "zorel.db": yield* fs.readFile(copy)
  }
  // Read now: Bun.Archive takes a Bun.file() as empty. One that can't be read fails the export: never a file with holes.
  let size = 0
  for (const folder of FOLDERS) {
    for (const f of filesUnder(join(dataDir, folder))) {
      if (f.startsWith(".tmp/")) continue // an artifact still being written (blob-store/disk.ts)
      const bytes = yield* fs.readFile(join(dataDir, folder, f))
      size += bytes.byteLength
      if (size > MAX_IMPORT_BYTES) return yield* new ExportTooLarge() // no Zorel would take it back
      files[`${folder}/${f}`] = bytes
    }
  }
  return yield* Effect.tryPromise(() => new Bun.Archive(files, { compress: "gzip" }).bytes())
}, Effect.scoped)

// Makes an unpacked database this computer's: attachment paths follow the data folder, and what came with it is inert.
const adopt = (db: Database, cameFrom: string, dataDir: string) => {
  db.run("PRAGMA journal_mode = DELETE") // one file, nothing beside it to move along
  const to = join(dataDir, "attachments")
  const root = resolve(to) + sep
  // Compared with "/": the file may come from Windows, or go to it.
  const plain = (p: string) => p.replaceAll("\\", "/")
  const from = `${plain(cameFrom).replace(/\/+$/, "")}/attachments/`
  db.transaction(() => {
    for (const r of db.query("SELECT id, path FROM attachments").all() as Array<{ id: string; path: string }>) {
      // Only files inside this computer's attachments folder: the archive chooses both the paths and dataDir.
      const p = plain(r.path).startsWith(from) ? resolve(to, ...plain(r.path).slice(from.length).split("/").filter(Boolean)) : resolve(r.path)
      if (p.startsWith(root)) db.run("UPDATE attachments SET path = ? WHERE id = ?", [p, r.id])
      else db.run("DELETE FROM attachments WHERE id = ?", [r.id])
    }
    // Whatever runs by itself or with more reach arrives off: the owner turns it back on after a look. The archive
    // may be someone else's.
    db.run("UPDATE routines SET enabled = 0, next_run_at = NULL")
    db.run("UPDATE mcp_servers SET enabled = 0")
    // A token made for the other Zorel opens nothing here (spec 064); an older export has no such table.
    if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'programs'").get()) db.run("DELETE FROM programs")
    // A WhatsApp session stays on the computer that linked it (spec 065); its conversations arrive with no agent, which erases their messages.
    if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'whatsapp_conversations'").get()) db.run("UPDATE whatsapp_conversations SET agent_id = NULL")
    db.run("UPDATE agents SET access = 'ask' WHERE access = 'full'")
  })()
}

// Unpacks a file someone gave us into `dir`, checks it is a whole Zorel export (Bun refuses an archive cut short, SQLite
// says if the database is damaged) and makes it ready to be this computer's. Asked when staging too, so a file that
// couldn't be applied is refused while the person is looking.
const open = (bytes: Uint8Array, dir: string, dataDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    // It can't be stopped, so leaving waits for it: the folder is only removed once nothing writes in it.
    yield* Effect.uninterruptible(Effect.tryPromise(() => new Bun.Archive(bytes).extract(dir, { glob: ["manifest.json", "zorel.db", ...FOLDERS.map((f) => `${f}/**`)] })))
    const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest))(yield* fs.readFileString(join(dir, "manifest.json")))
    return yield* withDatabase(join(dir, "zorel.db"), (db) => {
      const { quick_check } = db.query("PRAGMA quick_check(1)").get() as { quick_check: string }
      if (quick_check !== "ok") throw new Error(quick_check)
      const count = (table: string) => (db.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
      const counts = { projects: count("projects"), chats: count("chats") }
      adopt(db, manifest.dataDir, dataDir)
      return counts
    })
  }).pipe(Effect.mapError((cause) => new NotAnExport({ message: "not a Zorel export", cause })))

// Keeps a checked export as pending; the next start applies it. Returns what it holds, to show before restarting.
// Someone who leaves before the answer leaves nothing pending: the file gets its name only when it is whole.
export const stageImport = Effect.fn("workspace.stageImport")(function* (bytes: Uint8Array, dataDir: string) {
  const fs = yield* FileSystem.FileSystem
  const dir = yield* workFolder(join(dataDir, "tmp")) // the data folder's own disk: the rename below is one step
  const counts = yield* open(bytes, dir, dataDir)
  yield* fs.writeFile(join(dir, PENDING), bytes)
  yield* fs.rename(join(dir, PENDING), join(dataDir, PENDING))
  return counts
}, Effect.scoped)

export const pendingImport = (dataDir: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(join(dataDir, PENDING)))
export const cancelImport = (dataDir: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(join(dataDir, PENDING), { force: true }))

// The moves of an import. Each looks at where things are, so it can run again after being cut anywhere.
const forward = (fs: FileSystem.FileSystem, { old, incoming }: Journal) =>
  Effect.gen(function* () {
    for (const { at, kept } of old) if (!(yield* fs.exists(kept)) && (yield* fs.exists(at))) yield* fs.rename(at, kept)
    for (const { from, at } of incoming) if (yield* fs.exists(from)) yield* fs.rename(from, at)
  })
const back = (fs: FileSystem.FileSystem, { old, incoming }: Journal) =>
  Effect.gen(function* () {
    for (const { from, at } of incoming) if (!(yield* fs.exists(from)) && (yield* fs.exists(at))) yield* fs.rename(at, from)
    for (const { at, kept } of old) if ((yield* fs.exists(kept)) && !(yield* fs.exists(at))) yield* fs.rename(kept, at)
  })

// Carries out what READY holds. Without its journal the folder means nothing, so that goes first.
const swap = (fs: FileSystem.FileSystem, dataDir: string) =>
  Effect.gen(function* () {
    const ready = join(dataDir, READY)
    const forget = fs.remove(join(ready, JOURNAL), { force: true })
    const sweep = Effect.catch(fs.remove(ready, { recursive: true, force: true }), (e) => Effect.logWarning("import: leftovers not removed", ready, e.message))
    const halfway = (e: { readonly message: string }) => new ImportHalfway({ message: `an import is half applied and could not be undone (${e.message}); nothing was deleted: what it replaced is in ${join(dataDir, "backups")} and the rest in ${ready}` })
    const journal = yield* fs.readFileString(join(ready, JOURNAL)).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Journal))), Effect.mapError(halfway))
    yield* forward(fs, journal).pipe(
      Effect.catch((e) =>
        back(fs, journal).pipe(Effect.andThen(forget), Effect.mapError(halfway), Effect.andThen(sweep), Effect.andThen(Effect.fail(new ImportNotApplied({ message: e.message }))))
      )
    )
    // Done. A journal that stays finds nothing left to move at the next start.
    yield* Effect.catch(Effect.andThen(forget, sweep), (e) => Effect.logWarning("import: journal not removed", ready, e.message))
  })

// At start, before the database opens: the current database and its files move to backups/before-import-<time>/ and the
// imported ones take their place. True when an import was applied (this one, or one the last start was cut in).
export const applyPendingImport = Effect.fn("workspace.applyImport")(function* (dataDir: string, dbPath: string) {
  const fs = yield* FileSystem.FileSystem
  const pending = join(dataDir, PENDING)
  const ready = join(dataDir, READY)
  const tmp = join(dataDir, "tmp")
  const prepared = yield* Effect.gen(function* () {
    if (yield* fs.exists(join(ready, JOURNAL))) return true
    // What a start or an upload that was cut left behind; nothing else runs yet.
    yield* fs.remove(ready, { recursive: true, force: true })
    for (const left of (yield* fs.exists(tmp)) ? yield* fs.readDirectory(tmp) : []) if (left.startsWith(WORK)) yield* fs.remove(join(tmp, left), { recursive: true, force: true })
    if (!(yield* fs.exists(pending))) return false

    const dir = yield* workFolder(tmp)
    yield* open(yield* fs.readFile(pending), dir, dataDir).pipe(Effect.tapError(() => fs.remove(pending, { force: true }))) // unreadable: drop it rather than fail every start
    const keep = join(dataDir, "backups", `before-import-${new Date().toISOString().replace(/[:.]/g, "-")}`)
    yield* fs.makeDirectory(keep, { recursive: true })
    const database = ["", "-wal", "-shm", "-journal"].map((end) => ({ at: dbPath + end, kept: join(keep, basename(dbPath) + end) }))
    // The pages' files go with the old database; the imported one writes its own on start (syncPages).
    const folders = [...FOLDERS, PAGES_DIR].map((f) => ({ at: join(dataDir, f), kept: join(keep, f) }))
    const old = yield* Effect.filter([{ at: pending, kept: join(ready, PENDING) }, ...database, ...folders], (o) => fs.exists(o.at))
    const brought = yield* Effect.filter(FOLDERS, (f) => fs.exists(join(dir, f)))
    const journal: Journal = { old, incoming: [{ from: join(ready, "zorel.db"), at: dbPath }, ...brought.map((f) => ({ from: join(ready, f), at: join(dataDir, f) }))] }
    yield* fs.writeFileString(join(dir, JOURNAL), JSON.stringify(journal))
    yield* fs.rename(dir, ready)
    return true
  }).pipe(Effect.scoped, Effect.catchTag("PlatformError", (e) => Effect.fail(new ImportNotApplied({ message: e.message }))))
  if (prepared) yield* swap(fs, dataDir)
  return prepared
})

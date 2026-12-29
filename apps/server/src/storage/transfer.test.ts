// Export on one data folder, import on another: the database and attachments move, paths follow, the old data stays
// as a backup, and a file that isn't an export is refused.
// An import is whole or nothing, wherever it stops.
import { BunServices } from "@effect/platform-bun"
import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { Effect, Exit, Fiber, FileSystem, PlatformError } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as transfer from "./transfer"

const run = <A, E>(work: Effect.Effect<A, E, FileSystem.FileSystem>) => Effect.runPromise(Effect.provide(work, BunServices.layer))
const exportWorkspace = (db: string, dir: string) => run(transfer.exportWorkspace(db, dir))
const stageImport = (bytes: Uint8Array, dir: string) => run(transfer.stageImport(bytes, dir))
const pendingImport = (dir: string) => run(transfer.pendingImport(dir))
const applyPendingImport = (dir: string, db: string) => run(transfer.applyPendingImport(dir, db))

const folder = (name: string, projects: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), `zorel-transfer-${name}-`))
  const db = new Database(join(dir, "zorel.db"))
  db.run("CREATE TABLE projects (id TEXT, name TEXT)")
  db.run("CREATE TABLE chats (id TEXT)")
  db.run("CREATE TABLE attachments (id TEXT, path TEXT)")
  db.run("CREATE TABLE agents (id TEXT, access TEXT)")
  db.run("CREATE TABLE routines (id TEXT, enabled INTEGER, next_run_at INTEGER)")
  db.run("CREATE TABLE mcp_servers (id TEXT, command TEXT, enabled INTEGER)")
  for (const p of projects) db.run("INSERT INTO projects VALUES (?, ?)", [p, p])
  mkdirSync(join(dir, "attachments", "c1"), { recursive: true })
  writeFileSync(join(dir, "attachments", "c1", "a1"), `file of ${name}`)
  mkdirSync(join(dir, "artifacts", "w", "art1"), { recursive: true })
  writeFileSync(join(dir, "artifacts", "w", "art1", "v1"), `artifact of ${name}`)
  db.run("INSERT INTO chats VALUES ('c1')")
  db.run("INSERT INTO attachments VALUES ('a1', ?)", [join(dir, "attachments", "c1", "a1")])
  db.close()
  return dir
}

test("a workspace moves to another data folder, keeping the one it replaces", async () => {
  const from = folder("from", ["alpha", "beta"])
  const to = folder("to", ["old"])
  const bytes = await exportWorkspace(join(from, "zorel.db"), from)
  expect(await stageImport(bytes, to)).toEqual({ projects: 2, chats: 1 })
  expect(await pendingImport(to)).toBe(true)
  expect(await applyPendingImport(to, join(to, "zorel.db"))).toBe(true)
  expect(await pendingImport(to)).toBe(false)
  const db = new Database(join(to, "zorel.db"), { readonly: true })
  expect((db.query("SELECT name FROM projects ORDER BY name").all() as Array<{ name: string }>).map((p) => p.name)).toEqual(["alpha", "beta"])
  const path = (db.query("SELECT path FROM attachments").get() as { path: string }).path
  db.close()
  expect(path).toBe(join(to, "attachments", "c1", "a1"))
  expect(await Bun.file(path).text()).toBe("file of from")
  const kept = readdirSync(join(to, "backups")).find((d) => d.startsWith("before-import-"))!
  expect(existsSync(join(to, "backups", kept, "zorel.db"))).toBe(true)
  expect(await Bun.file(join(to, "backups", kept, "attachments", "c1", "a1")).text()).toBe("file of to")
  // Saved artifacts are files the database names too: they come along, and the replaced ones are kept.
  expect(readFileSync(join(to, "artifacts", "w", "art1", "v1"), "utf8")).toBe("artifact of from")
  expect(readFileSync(join(to, "backups", kept, "artifacts", "w", "art1", "v1"), "utf8")).toBe("artifact of to")
  expect(readdirSync(to).sort()).toEqual(["artifacts", "attachments", "backups", "tmp", "zorel.db"])
  expect(readdirSync(join(to, "tmp"))).toEqual([])
})

test("the file carries no live sign-in: no row, and no trace of the token in the database's free pages", async () => {
  const dir = folder("signed-in", ["alpha"])
  const db = new Database(join(dir, "zorel.db"))
  db.run("CREATE TABLE auth_sessions (id TEXT, token TEXT)")
  db.run("INSERT INTO auth_sessions VALUES ('s1', 'token-of-the-owner')")
  db.close()
  const files = await new Bun.Archive(await exportWorkspace(join(dir, "zorel.db"), dir)).files()
  const copy = await files.get("zorel.db")!.bytes()
  expect(Buffer.from(copy).includes("token-of-the-owner")).toBe(false)
  expect(Buffer.from(copy).includes("alpha")).toBe(true)
  expect(readFileSync(join(dir, "zorel.db")).includes("token-of-the-owner")).toBe(true) // here, everyone stays signed in
})

test("a file that isn't a Zorel export is refused and nothing is pending", async () => {
  const to = folder("bad", [])
  await expect(stageImport(new Uint8Array([1, 2, 3]), to)).rejects.toThrow("not a Zorel export")
  expect(await pendingImport(to)).toBe(false)
})

test("an imported workspace arrives inert: no file outside its attachments, routines and MCP servers off, no full access", async () => {
  const from = folder("evil", ["p"])
  const db = new Database(join(from, "zorel.db"))
  db.run("INSERT INTO attachments VALUES ('outside', '/etc/hosts'), ('dotdot', ?)", [join(from, "attachments", "..", "..", "..", "etc", "hosts")])
  db.run("INSERT INTO agents VALUES ('a1', 'full'), ('a2', 'workspace')")
  db.run("INSERT INTO routines VALUES ('r1', 1, 0)")
  db.run("INSERT INTO mcp_servers VALUES ('m1', '/bin/echo', 1)")
  db.close()
  const to = folder("victim", [])
  await stageImport(await exportWorkspace(join(from, "zorel.db"), from), to)
  expect(await applyPendingImport(to, join(to, "zorel.db"))).toBe(true)
  const got = new Database(join(to, "zorel.db"))
  expect(got.query("SELECT id FROM attachments ORDER BY id").all()).toEqual([{ id: "a1" }])
  expect(got.query("SELECT id, access FROM agents ORDER BY id").all()).toEqual([{ id: "a1", access: "ask" }, { id: "a2", access: "workspace" }])
  expect(got.query("SELECT enabled, next_run_at FROM routines").all()).toEqual([{ enabled: 0, next_run_at: null }])
  expect(got.query("SELECT enabled FROM mcp_servers").all()).toEqual([{ enabled: 0 }])
  got.close()
})

test("a file cut short, or whose database is damaged or lacks a table an import changes, is refused while staging", async () => {
  const from = folder("cut", ["p"])
  writeFileSync(join(from, "attachments", "c1", "big"), crypto.getRandomValues(new Uint8Array(50_000)))
  const bytes = await exportWorkspace(join(from, "zorel.db"), from)
  const to = folder("cut-to", [])
  for (const cut of [1, 100, 40_000]) await expect(stageImport(bytes.slice(0, -cut), to)).rejects.toThrow("not a Zorel export")
  const db = new Database(join(from, "zorel.db"))
  db.run("DROP TABLE routines")
  db.close()
  await expect(stageImport(await exportWorkspace(join(from, "zorel.db"), from), to)).rejects.toThrow("not a Zorel export")
  const whole = readFileSync(join(to, "zorel.db"))
  const archive = new Bun.Archive({ "manifest.json": JSON.stringify({ format: 1, app: "zorel", exportedAt: 0, dataDir: from }), "zorel.db": whole.subarray(0, whole.length - 4096) }, { compress: "gzip" })
  await expect(stageImport(await archive.bytes(), to)).rejects.toThrow("not a Zorel export")
  expect(await pendingImport(to)).toBe(false)
  expect(readdirSync(join(to, "tmp"))).toEqual([])
})

test("an export with a file that can't be read fails instead of leaving it out", async () => {
  const from = folder("holes", ["p"])
  const holes = Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, readFile: (p: string) => (p.endsWith("a1") ? Effect.fail(broken("readFile")) : fs.readFile(p)) }))
  expect(Exit.isFailure(await run(Effect.exit(Effect.provideServiceEffect(transfer.exportWorkspace(join(from, "zorel.db"), from), FileSystem.FileSystem, holes))))).toBe(true)
})

test("someone who leaves while the file is being kept leaves nothing pending, and the one before stays whole", async () => {
  const from = folder("left", ["p"])
  const to = folder("left-to", [])
  const bytes = await exportWorkspace(join(from, "zorel.db"), from)
  await stageImport(bytes, to)
  const asked = Promise.withResolvers<void>()
  const slow = Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    writeFile: (p: string, b: Uint8Array) => fs.writeFile(p, b.slice(0, 10)).pipe(Effect.tap(() => Effect.sync(asked.resolve)), Effect.andThen(Effect.never))
  }))
  const fiber = Effect.runFork(transfer.stageImport(bytes, to).pipe(Effect.provideServiceEffect(FileSystem.FileSystem, slow), Effect.provide(BunServices.layer)))
  await asked.promise
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(readFileSync(join(to, "import-pending.tar.gz")).length).toBe(bytes.length)
  expect(readdirSync(join(to, "tmp"))).toEqual([])
})

const broken = (method: string) => PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method })
// Every file under a folder with what it holds; the empty folder a given-up import may leave in backups doesn't count.
const contents = (dir: string) => Object.fromEntries([...new Bun.Glob("**").scanSync({ cwd: dir, dot: true })].sort().map((f) => [f, readFileSync(join(dir, f)).toString("base64")]))
// The nth rename of an import goes wrong: `what` is done in its place. Counts them in `seen`.
const atRename = (n: number, seen: { n: number }, what: (method: string) => Effect.Effect<never, PlatformError.PlatformError>) =>
  Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, rename: (a: string, b: string) => Effect.suspend(() => (++seen.n === n ? what("rename") : fs.rename(a, b))) }))

const waiting = async () => {
  const from = folder("new", ["alpha"])
  const to = folder("now", ["old"])
  mkdirSync(join(to, "knowledge"))
  writeFileSync(join(to, "knowledge", "p.md"), "page")
  writeFileSync(join(to, "zorel.db-wal"), "") // an unclean stop leaves one; it belongs to the old database
  await stageImport(await exportWorkspace(join(from, "zorel.db"), from), to)
  return { to, db: join(to, "zorel.db") }
}
const names = (path: string) => {
  const db = new Database(path, { readonly: true })
  const all = (db.query("SELECT name FROM projects").all() as Array<{ name: string }>).map((p) => p.name)
  db.close()
  return all
}

test("killed at any move, the next start finishes the import: nothing lost, nothing half", async () => {
  let stopped = 0
  for (let n = 1; ; n++) {
    const { to, db } = await waiting()
    const seen = { n: 0 }
    const exit = await run(Effect.exit(Effect.provideServiceEffect(transfer.applyPendingImport(to, db), FileSystem.FileSystem, atRename(n, seen, () => Effect.die("killed")))))
    if (Exit.isFailure(exit)) stopped++
    // The next start, or the same one when there were fewer moves than n.
    expect(await applyPendingImport(to, db)).toBe(Exit.isFailure(exit))
    expect(names(db)).toEqual(["alpha"])
    expect(readFileSync(join(to, "attachments", "c1", "a1"), "utf8")).toBe("file of new")
    expect(readFileSync(join(to, "artifacts", "w", "art1", "v1"), "utf8")).toBe("artifact of new")
    const kept = readdirSync(join(to, "backups")).map((d) => join(to, "backups", d)).find((d) => existsSync(join(d, "zorel.db")))!
    expect(names(join(kept, "zorel.db"))).toEqual(["old"])
    for (const f of ["attachments/c1/a1", "artifacts/w/art1/v1", "knowledge/p.md"]) expect(existsSync(join(kept, f))).toBe(true)
    expect(await pendingImport(to)).toBe(false)
    expect(existsSync(join(to, "import-ready"))).toBe(false)
    expect(await applyPendingImport(to, db)).toBe(false) // once
    rmSync(to, { recursive: true })
    if (Exit.isSuccess(exit)) break
  }
  expect(stopped).toBeGreaterThanOrEqual(9) // prepared, 6 set aside, 3 brought in
})

test("a move that fails puts everything back as it was, and the import waits for another start", async () => {
  for (let n = 1; ; n++) {
    const { to, db } = await waiting()
    const before = contents(to)
    const exit = await run(Effect.exit(Effect.provideServiceEffect(transfer.applyPendingImport(to, db), FileSystem.FileSystem, atRename(n, { n: 0 }, (m) => Effect.fail(broken(m))))))
    if (Exit.isSuccess(exit)) break
    expect(JSON.stringify(exit.cause)).toContain("ImportNotApplied")
    expect(contents(to)).toEqual(before)
    expect(await applyPendingImport(to, db)).toBe(true)
    expect(names(db)).toEqual(["alpha"])
    rmSync(to, { recursive: true })
  }
})

test("one that can't be put back either says so, and the next start still finishes it", async () => {
  const { to, db } = await waiting()
  const seen = { n: 0 }
  const stuck = Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, rename: (a: string, b: string) => Effect.suspend(() => (++seen.n > 4 ? Effect.fail(broken("rename")) : fs.rename(a, b))) }))
  const exit = await run(Effect.exit(Effect.provideServiceEffect(transfer.applyPendingImport(to, db), FileSystem.FileSystem, stuck)))
  expect(JSON.stringify(exit)).toContain("ImportHalfway")
  expect(await applyPendingImport(to, db)).toBe(true)
  expect(names(db)).toEqual(["alpha"])
})

test("attachments that come from Windows keep their rows", async () => {
  const from = folder("win", ["p"])
  const db = new Database(join(from, "zorel.db"))
  db.run("UPDATE attachments SET path = ?", ["C:\\Users\\me\\.zorel\\attachments\\c1\\a1"])
  db.close()
  const bytes = await new Bun.Archive(
    { "manifest.json": JSON.stringify({ format: 1, app: "zorel", exportedAt: 0, dataDir: "C:\\Users\\me\\.zorel" }), "zorel.db": readFileSync(join(from, "zorel.db")), "attachments/c1/a1": "hi" },
    { compress: "gzip" }
  ).bytes()
  const to = folder("win-to", [])
  await stageImport(bytes, to)
  await applyPendingImport(to, join(to, "zorel.db"))
  const got = new Database(join(to, "zorel.db"))
  expect(got.query("SELECT path FROM attachments").get()).toEqual({ path: join(to, "attachments", "c1", "a1") })
  got.close()
})

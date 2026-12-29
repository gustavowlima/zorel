// A reset erases what Zorel keeps in its data folder and nothing else, goes on where it was cut, and is refused on a
// server. Every folder here is a temporary one and the keychain is a fake: nothing in this file can reach ~/.zorel.
import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyPendingReset, askForReset, copiesIn, isOurs, isResettable, sweepReset } from "./reset"

const root = mkdtempSync(join(tmpdir(), "zorel-reset-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const file = (path: string, text = "x") => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, text)
  return path
}
// A person's machine in a temp folder: Zorel's data, and beside it their project and another tool's sign-in.
const machine = () => {
  const home = mkdtempSync(join(root, "home-"))
  const data = join(home, ".zorel")
  mkdirSync(data)
  const db = new Database(join(data, "zorel.db"))
  db.run("PRAGMA journal_mode = WAL")
  db.run("CREATE TABLE chats (id TEXT)")
  db.close()
  for (const f of ["accounts/a1/login.json", "attachments/c1/a", "knowledge/page.md", "worktrees/p1/c1/draft.ts", "worktrees/p1/c2/x", "browser/state/s", "vault.key"]) file(join(data, f))
  return { home, data, project: file(join(home, "project", "src", "main.ts"), "their work"), login: file(join(home, ".claude", "login.json"), "their login") }
}
const forgotten: string[] = []
const apply = (data: string, home = data, patience = 0) => Effect.runPromise(applyPendingReset(data, { forget: async (name) => forgotten.push(name), home, patience }))

test("everything Zorel made goes; what it didn't make, and what links point at, stays", async () => {
  const { home, data, project, login } = machine()
  file(join(data, "notes-of-mine.txt"))
  symlinkSync(join(home, ".claude"), join(data, "accounts", "linked")) // a link inside
  symlinkSync(join(home, "project"), join(data, "runs")) // a whole Zorel folder that is a link out
  linkSync(project, join(data, "attachments", "c1", "hard")) // the same file by another name
  chmodSync(project, 0o444)
  mkdirSync(join(data, "agent-work", "a1", "locked"), { recursive: true })
  file(join(data, "agent-work", "a1", "locked", "f"))
  chmodSync(join(data, "agent-work", "a1", "locked"), 0o500) // a package cache makes these
  askForReset(data, ["OPENAI_API_KEY", "vault:v1"])
  forgotten.length = 0
  expect(await apply(data)).toBe(true)
  expect(readdirSync(data).filter((n) => !n.startsWith("reset-old-"))).toEqual(["notes-of-mine.txt"]) // before the first deletion
  await sweepReset(data)
  expect(readdirSync(data)).toEqual(["notes-of-mine.txt"])
  expect(readFileSync(project, "utf8")).toBe("their work")
  expect(statSync(project).mode & 0o777).toBe(0o444)
  expect(readFileSync(login, "utf8")).toBe("their login")
  expect(forgotten.sort()).toEqual(["OPENAI_API_KEY", "vault:v1"])
  expect(await apply(data)).toBe(false) // once
})

test("without being asked for, a start erases nothing", async () => {
  const { data } = machine()
  const before = readdirSync(data).sort()
  expect(await apply(data)).toBe(false)
  await sweepReset(data)
  expect(readdirSync(data).sort()).toEqual(before)
})

test("a reset cut halfway goes on at the next start", async () => {
  const { data } = machine()
  askForReset(data, ["vault:v1"])
  // Cut after the first moves: the database is aside, the rest and the marker are still here.
  mkdirSync(join(data, "reset-old-1"))
  Bun.spawnSync(["mv", join(data, "zorel.db"), join(data, "accounts"), join(data, "reset-old-1")])
  forgotten.length = 0
  expect(await apply(data)).toBe(true)
  expect(forgotten).toEqual(["vault:v1"])
  await sweepReset(data)
  expect(readdirSync(data)).toEqual([])
})

test("files set aside that a start didn't get to delete go in the next, and a new workspace is left alone", async () => {
  const { data } = machine()
  askForReset(data, [])
  await apply(data)
  file(join(data, "zorel.db"), "the new one")
  await sweepReset(data)
  expect(readdirSync(data)).toEqual(["zorel.db"])
})

test("a folder that can't be moved stops the start, and the next one finishes", async () => {
  const { data } = machine()
  askForReset(data, [])
  chmodSync(data, 0o500)
  const stopped = await Effect.runPromiseExit(applyPendingReset(data, { forget: async () => {}, home: data, patience: 0 }))
  chmodSync(data, 0o700)
  expect(Exit.isFailure(stopped)).toBe(true)
  expect(await apply(data)).toBe(true)
})

test("while another engine has the database open nothing is erased, and the reset is called off", async () => {
  const { data } = machine()
  const db = new Database(join(data, "zorel.db"))
  db.run("PRAGMA journal_mode = WAL")
  db.query("SELECT * FROM chats").all() // idle, as an engine between requests
  askForReset(data, [])
  expect(await apply(data)).toBe(false)
  db.close()
  expect(existsSync(join(data, "zorel.db"))).toBe(true)
  expect(existsSync(join(data, "accounts", "a1", "login.json"))).toBe(true)
  expect(await apply(data)).toBe(false)
})

test("a marker that came with a copy of the folder, or that can't be read, erases nothing", async () => {
  const { home, data } = machine()
  askForReset(data, [])
  const copy = join(home, "copy")
  Bun.spawnSync(["cp", "-r", data, copy])
  expect(await apply(copy)).toBe(false)
  expect(existsSync(join(copy, "zorel.db"))).toBe(true)
  const { data: broken } = machine()
  writeFileSync(join(broken, "reset-pending.json"), "{")
  expect(await apply(broken)).toBe(false)
  expect(existsSync(join(broken, "zorel.db"))).toBe(true)
})

test("a test folder's reset leaves the keys the person's own Zorel uses", async () => {
  const mine = machine()
  const other = machine()
  askForReset(other.data, ["ANTHROPIC_API_KEY", "google-client", "vault:v1", "mcp:s1", "mcp-oauth:s1"])
  forgotten.length = 0
  await apply(other.data, mine.data)
  expect(forgotten.sort()).toEqual(["mcp-oauth:s1", "mcp:s1", "vault:v1"])
  expect(existsSync(join(mine.data, "zorel.db"))).toBe(true)
})

test("only the desktop's own engine resets, and only a folder that is all Zorel's", () => {
  const { home, data } = machine()
  const db = join(data, "zorel.db")
  const app = { ZOREL_PARENT_PID: "1" }
  expect(isResettable(data, db, app, data)).toBe(true)
  expect(isResettable(data, db, { ...app, ZOREL_SERVER: "1" }, data)).toBe(false)
  expect(isResettable(data, db, {}, data)).toBe(false) // nobody to open it again
  expect(isResettable(data, join(home, "elsewhere.db"), app, data)).toBe(false)
  // ZOREL_HOME at a folder of the person's, where "tools" may be theirs.
  expect(isResettable(data, db, app, join(home, "usual"))).toBe(true)
  file(join(data, "photo.jpg"))
  expect(isResettable(data, db, app, join(home, "usual"))).toBe(false)
  expect(copiesIn(data)).toBe(2)
})

test("a link in place of what was set aside goes as a link", async () => {
  const { home, data, project } = machine()
  symlinkSync(join(home, "project"), join(data, "reset-old-9"))
  await sweepReset(data)
  expect(existsSync(project)).toBe(true)
  expect(lstatSync(join(data, "reset-old-9"), { throwIfNoEntry: false })).toBeUndefined()
})

test("every name the server gives something in the data folder is one the reset knows", async () => {
  const unknown: string[] = []
  let seen = 0
  const src = join(import.meta.dir, "..")
  for (const path of new Bun.Glob("**/*.ts").scanSync(src)) {
    if (path.includes(".test.") || path === "storage/reset.ts") continue
    seen++
    const source = await Bun.file(join(src, path)).text()
    for (const [, name] of source.matchAll(/(?:join|resolve)\((?:\w+\.)?(?:dataDir|yield\* DataDir), "([^"]+)"/g)) if (!isOurs(name!)) unknown.push(`${path}: ${name}`)
  }
  expect(unknown).toEqual([])
  expect(seen).toBeGreaterThan(200) // the whole server: a scan of one folder would find nothing and pass
})

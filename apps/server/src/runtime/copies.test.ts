// Tasks of one goal that edit the same project at the same time (spec 060). The model is scripted; git and the folders are real.
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Repository, Store } from "../db"
import { runWith, scripted, texts, type Turn, until } from "../fixtures/scripted-team"
import { Runtime } from "../runtime"

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" }).toString()
const folder = () => mkdtempSync(join(tmpdir(), "zorel-parts-"))
const repo = () => {
  const path = folder()
  git(path, "init", "-q", "-b", "main")
  writeFileSync(join(path, "a.txt"), "one\ntwo\nthree\n")
  git(path, "add", "-A")
  git(path, "commit", "-qm", "first")
  return path
}
const read = (path: string, file: string) => readFileSync(join(path, file), "utf8")

// The lead gives Ana and Rex a part each in one turn; `part` is what they do.
const team = (path: string, part: (who: "one" | "two", t: Turn) => Promise<string>) => {
  const woken: string[] = []
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) return part(/^Part one$/m.test(t.last) ? "one" : "two", t)
    if (t.last.startsWith("Your changes and the project's")) return part("two", t)
    if (t.last !== "go") {
      woken.push(t.last)
      return "ok"
    }
    await t.call("zorel_start_task", { agent: "@ana", task: "Part one" })
    await t.call("zorel_start_task", { agent: "@rex", task: "Part two" })
    return "started"
  })
  const start = Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const ids: string[] = []
    for (const name of ["Lead", "Ana", "Rex"]) ids.push((yield* store.createAgent({ name, instructions: "", model: "x/y", access: "workspace" })).id)
    const project = yield* store.createProject({ name: "Shop", brief: "", path })
    const chat = yield* store.createChat({ projectId: project.id, agentIds: ids, model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "go" })
    return { store, runtime, chat, ids }
  })
  return { engine, start, woken }
}
// Resolves for both parts once both are at work, however long each took to start.
const meeting = () => {
  let here = 0
  let open = () => {}
  const both = new Promise<void>((go) => (open = go))
  return () => {
    if (++here === 2) open()
    return both
  }
}
const parts = (store: Repository, chatId: string) => Effect.map(store.chats(), (all) => all.filter((c) => c.parentId === chatId))
const copies = (store: Repository, chatId: string) => Effect.map(parts(store, chatId), (all) => all.flatMap((c) => Object.values(c.agentWorktrees)))
// Everyone of the goal is done: no turn at work or waiting, and nothing left to put away after one.
const quiet = (chatId: string) =>
  until(() => Effect.gen(function* () {
    const [store, runtime] = [yield* Store, yield* Runtime]
    if ((yield* store.turnsIn("queued")).length || (yield* store.turnsIn("running")).length) return false
    return [chatId, ...(yield* parts(store, chatId)).map((c) => c.id)].every((id) => !runtime.busy(id))
  }), 1500)

test("two parts at once work in different folders and both land in the project, uncommitted, before the lead goes on", () => {
  const path = repo()
  writeFileSync(join(path, "a.txt"), "one, being changed\ntwo\nthree\n") // the person's own work, not committed
  const cwds = new Set<string>()
  const bothHere = meeting()
  const { engine, start, woken } = team(path, async (who, t) => {
    cwds.add(t.cwd)
    expect(read(t.cwd, "a.txt")).toContain("being changed") // a copy starts with it
    await bothHere()
    writeFileSync(join(t.cwd, `${who}.txt`), who)
    if (who === "two") writeFileSync(join(t.cwd, "a.txt"), read(t.cwd, "a.txt").replace("three", "three, by Rex"))
    return "Did it.\nStatus: done"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat } = yield* start
    yield* until(() => Effect.sync(() => woken.length === 1), 1500)
    expect(cwds.size).toBe(2)
    expect(read(path, "one.txt")).toBe("one")
    expect(read(path, "two.txt")).toBe("two")
    expect(read(path, "a.txt")).toBe("one, being changed\ntwo\nthree, by Rex\n")
    expect(git(path, "log", "--oneline").trim().split("\n")).toHaveLength(1)
    expect(git(path, "diff", "--cached", "--name-only")).toBe("")
    expect(git(path, "branch", "--list", "zorel/*")).toBe("")
    expect(yield* copies(store, chat.id)).toEqual([])
    expect((yield* texts(store, chat.id)).join("\n")).toMatch(/not committed: a\.txt, two\.txt|join the project as soon/)
  }))
}, 30_000)

test("two parts that change the same place: the second agent settles it, and the lead hears once, after", () => {
  const path = repo()
  let marked = ""
  const bothHere = meeting()
  const { engine, start, woken } = team(path, async (who, t) => {
    if (t.last.startsWith("Your changes and the project's")) {
      marked = read(t.cwd, "a.txt")
      writeFileSync(join(t.cwd, "a.txt"), "one\ntwo, by both\nthree\n")
      return "Settled.\nStatus: done"
    }
    await bothHere()
    if (who === "two") await Bun.sleep(1000) // the first part is in by then
    writeFileSync(join(t.cwd, "a.txt"), `one\ntwo, by ${who}\nthree\n`)
    return "Did it.\nStatus: done"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat } = yield* start
    yield* until(() => Effect.sync(() => woken.length > 0), 1500)
    expect(marked).toContain("<<<<<<< project")
    expect(marked).toContain("two, by one")
    expect(marked).toContain("two, by two")
    expect(read(path, "a.txt")).toBe("one\ntwo, by both\nthree\n")
    expect(woken).toHaveLength(1)
    expect(yield* copies(store, chat.id)).toEqual([])
  }))
}, 30_000)

test("a blocked part stays in its copy, and the lead and the person hear so", () => {
  const path = repo()
  const bothHere = meeting()
  const { engine, start } = team(path, async (who, t) => {
    await bothHere()
    writeFileSync(join(t.cwd, `${who}.txt`), who)
    return who === "one" ? "Did it.\nStatus: done" : "I need a key.\nStatus: blocked"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, ids } = yield* start
    yield* until(() => Effect.map(texts(store, chat.id), (all) => all.some((t) => t.includes("Its changes are not in the project"))), 1500)
    yield* until(() => Effect.sync(() => existsSync(join(path, "one.txt"))), 1500)
    expect(existsSync(join(path, "two.txt"))).toBe(false)
    const [rex] = (yield* parts(store, chat.id)).filter((c) => c.agentIds[0] === ids[2])
    expect(rex!.agentWorktrees[ids[2]!]!.ready).toBeUndefined()
    // The person merges it from its card.
    yield* quiet(chat.id)
    expect((yield* runtime.joinPart(rex!.id)).state).toBe("joined")
    expect(read(path, "two.txt")).toBe("two")
  }))
}, 30_000)

test("a part that waited for the folder when Zorel closed joins at the next start", async () => {
  const path = repo()
  const dbPath = join(folder(), "zorel.db")
  const bothHere = meeting()
  const { engine, start } = team(path, async (who, t) => {
    await bothHere()
    writeFileSync(join(t.cwd, `${who}.txt`), who)
    return "I need a key.\nStatus: blocked"
  })
  const chatId = await runWith(engine, Effect.gen(function* () {
    const { store, chat } = yield* start
    yield* until(() => Effect.map(copies(store, chat.id), (all) => all.length === 1), 1500)
    yield* quiet(chat.id)
    for (const c of yield* parts(store, chat.id)) for (const [id, copy] of Object.entries(c.agentWorktrees)) yield* store.setAgentWorktree(c.id, id, { ...copy, ready: true })
    return chat.id
  }), dbPath)
  expect([existsSync(join(path, "one.txt")), existsSync(join(path, "two.txt"))].filter(Boolean)).toHaveLength(1)
  await runWith(engine, Effect.flatMap(Store, (store) => Effect.map(copies(store, chatId), (all) => expect(all).toEqual([]))), dbPath)
  expect([existsSync(join(path, "one.txt")), existsSync(join(path, "two.txt"))]).toEqual([true, true])
}, 30_000)

test("without git the parts take turns in the folder", () => {
  const path = folder()
  let atOnce = 0
  let most = 0
  const { engine, start, woken } = team(path, async (who, t) => {
    most = Math.max(most, ++atOnce)
    await Bun.sleep(300)
    writeFileSync(join(t.cwd, `${who}.txt`), who)
    atOnce--
    return "Did it.\nStatus: done"
  })
  return runWith(engine, Effect.gen(function* () {
    yield* start
    yield* until(() => Effect.sync(() => woken.length > 0), 1500)
    expect(most).toBe(1)
    expect([read(path, "one.txt"), read(path, "two.txt")]).toEqual(["one", "two"])
    expect(woken).toHaveLength(1)
  }))
}, 30_000)

test("Stop on a part that waits for the folder ends it, and the lead hears so", () => {
  const path = folder() // no git: the parts take turns
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  const seen: string[] = []
  const { engine, start, woken } = team(path, async (who) => {
    seen.push(who)
    await held
    return "Did it.\nStatus: done"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, ids } = yield* start
    yield* until(() => Effect.map(parts(store, chat.id), (all) => all.length === 2 && seen.length === 1), 1500)
    const waits = (yield* parts(store, chat.id)).find((c) => c.agentIds[0] === ids[seen[0] === "one" ? 2 : 1])!
    yield* Effect.sleep("200 millis") // in the line for the folder
    yield* runtime.interrupt(waits.id)
    yield* until(() => Effect.map(texts(store, chat.id), (all) => all.some((t) => t.includes("ended without an answer"))), 500)
    release()
    yield* until(() => Effect.sync(() => woken.length > 0 && !runtime.busy(chat.id)), 1500)
    expect(seen).toHaveLength(1)
  }))
}, 30_000)

test("a reviewer whose changes clash settles them, and its verdict still reaches the lead", () => {
  const path = repo()
  let [reviewing, written] = [() => {}, () => {}]
  const reviewStarts = new Promise<void>((go) => (reviewing = go))
  const anaWrote = new Promise<void>((go) => (written = go))
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Your changes and the project's")) {
      writeFileSync(join(t.cwd, "a.txt"), "one\ntwo, by both\nthree\n")
      return "Settled.\nVerdict: approved"
    }
    if (/^Part one$/m.test(t.last)) {
      await reviewStarts // both start from the same text
      writeFileSync(join(t.cwd, "a.txt"), "one\ntwo, by Ana\nthree\n")
      written()
      return "Did it.\nStatus: done"
    }
    if (t.last === "go") {
      await t.call("zorel_start_task", { agent: "@ana", task: "Part one" })
      await Bun.sleep(300) // Ana has the folder
      await t.call("zorel_request_review", { agent: "@rex", subject: "The text" })
      return "started"
    }
    if (t.cwd !== path) {
      reviewing()
      await anaWrote
      writeFileSync(join(t.cwd, "a.txt"), "one\ntwo, by Rex\nthree\n")
      return "Changed a line.\nVerdict: changes_requested"
    }
    return "ok"
  })
  const { start } = team(path, async () => "")
  return runWith(engine, Effect.gen(function* () {
    const { store, chat } = yield* start
    yield* until(() => Effect.map(texts(store, chat.id), (all) => all.some((t) => t.includes("Settled."))), 1500)
    expect((yield* texts(store, chat.id)).find((t) => t.includes("Settled."))).toContain("Review verdict (read by the server): approved")
    expect((yield* store.reviewsAsked(chat.id, chat.agentIds[0]!)).map((r) => [r.verdict, r.closed])).toEqual([["approved", "done"]])
    expect(read(path, "a.txt")).toBe("one\ntwo, by both\nthree\n")
  }))
}, 30_000)

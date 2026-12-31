import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { canonical, sameName, Store, twins } from "./db"
import { backupsOf, LEGACY_MIGRATIONS } from "./migrate"
import { recall } from "./memory/chat"
import { setEmbedder, settled } from "./memory/vectors"
import { mappedOf } from "./memory/context"

const run = <A>(path: string, f: (r: typeof Store.Service) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(Store.layer(path)))))

test("memories: dedupe by normalized text, FTS search by scope, excludes those already in the prompt", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "Site", brief: "" })
      const a = (yield* r.addMemory({ scope: `project:${p.id}`, text: "Deploys go to Vercel on Fridays", state: "active", origin: "manual", chatId: null }))!
      expect(yield* r.addMemory({ scope: `project:${p.id}`, text: "deploys go to vercel on fridays!", state: "pending", origin: "auto", chatId: null })).toBeUndefined()
      const b = (yield* r.addMemory({ scope: "user", text: "Prefers short answers", state: "active", origin: "manual", chatId: null }))!
      yield* r.addMemory({ scope: "project:other", text: "Deploys on Fly.io", state: "active", origin: "manual", chatId: null })

      const scopes = ["user", `project:${p.id}`]
      expect((yield* r.searchMemories(scopes, "how do I deploy?", [], 5)).map((m) => m.id)).toEqual([a.id])
      expect(yield* r.searchMemories(scopes, "how do I deploy?", [a.id], 5)).toEqual([])
      expect((yield* r.searchMemories(scopes, "answers", [], 5)).map((m) => m.id)).toEqual([b.id])
      expect(yield* r.activeMemories([])).toEqual([]) // empty list doesn't break the IN

      yield* r.updateMemory(a.id, { text: "Deploys go to Netlify" })
      expect((yield* r.searchMemories(scopes, "netlify", [], 5)).map((m) => m.id)).toEqual([a.id])
      yield* r.removeProject(p.id)
      expect(yield* r.memory(a.id)).toBeUndefined()
    })
  ))

test("learning keeps at once: a correction replaces and Undo restores; old proposals are adopted; unlearned chats are found", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const old = (yield* r.keep({ scope: "user", kind: "fact", text: "Lives in Sao Paulo", origin: "auto", chatId: null }))!
      expect(old.state).toBe("active")
      const moved = (yield* r.keep({ scope: "user", kind: "fact", text: "Lives in Berlin", origin: "auto", chatId: null, replaces: old.id }))!
      expect([(yield* r.memory(old.id))!.state, moved.state]).toEqual(["forgotten", "active"])
      yield* r.updateMemory(moved.id, { state: "forgotten" })
      yield* r.restoreReplaced(moved.id) // the chat's Undo
      expect((yield* r.memory(old.id))!.state).toBe("active")
      // A skill's improvement is written onto it; the old steps become a version.
      const skill = (yield* r.keep({ scope: "user", kind: "skill", title: "Release", text: "1. test", origin: "auto", chatId: null }))!
      const better = (yield* r.keep({ scope: "user", kind: "skill", title: "Release", text: "1. test\n2. tag", origin: "auto", chatId: null, replaces: skill.id }))!
      expect([better.id, better.text]).toEqual([skill.id, "1. test\n2. tag"])
      expect((yield* r.memoryVersions(skill.id)).map((v) => v.text)).toEqual(["1. test"])
      // Proposals left from when learning waited: kept at start.
      yield* r.addMemory({ scope: "user", text: "Likes tea", state: "pending", origin: "auto", chatId: null })
      expect(yield* r.adoptPending()).toBe(1)
      expect((yield* r.memories()).filter((m) => m.state === "pending")).toEqual([])
      expect((yield* r.memories()).find((m) => m.text === "Likes tea")?.state).toBe("active")
      // A chat with something the person said that no learning read yet.
      const chat = yield* r.createChat({ projectId: null, agentIds: [], model: "claude-cli/sonnet" })
      expect(yield* r.chatsToLearn()).toEqual([])
      const said = yield* r.addMessage({ chatId: chat.id, role: "user", agentId: null, text: "I use tabs", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      expect(yield* r.chatsToLearn()).toEqual([chat.id])
      yield* r.setLearned(chat.id, said.at)
      expect(yield* r.chatsToLearn()).toEqual([])
    })
  ))

test("memories: the same fact in other small words confirms the existing one; another meaning, owner or scope stays apart", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const add = (text: string, scope = "project:p", extra: { owner?: string } = {}) => r.addMemory({ scope, text, state: "active", origin: "auto", chatId: null, ...extra })
      // Merged: dropped article, plural, third-person rewrite.
      expect(yield* add("The API runs on port 8080")).toBeDefined()
      expect(yield* add("API runs on port 8080")).toBeUndefined()
      expect(yield* add("Deploys happen on Fridays")).toBeDefined()
      expect(yield* add("Deploys happen on Friday")).toBeUndefined()
      expect(yield* add("Uses Neovim as the editor", "user")).toBeDefined()
      expect(yield* add("The user uses Neovim as their editor", "user")).toBeUndefined()
      // Kept apart: reversed order, a negation, another number, another owner, another scope.
      expect(yield* add("Prefers TypeScript over JavaScript")).toBeDefined()
      expect(yield* add("Prefers JavaScript over TypeScript")).toBeDefined()
      expect(yield* add("Never deploys happen on Fridays")).toBeDefined()
      expect(yield* add("The API runs on port 8081")).toBeDefined()
      expect(yield* add("The user uses Neovim as their editor", "user", { owner: "bob" })).toBeDefined()
      expect(yield* add("API runs on port 8080", "project:q")).toBeDefined()
      // Forgotten, then said again in other words: the same fact, so automatic learning doesn't bring it back.
      // A different fact is still learned.
      const old = (yield* add("Likes emojis", "user"))!
      yield* r.updateMemory(old.id, { state: "forgotten" })
      expect(yield* add("Likes the emojis", "user")).toBeUndefined()
      expect(yield* add("Likes emoji stickers", "user")).toBeDefined()
      expect(canonical("The user uses Neovim as their editor")).toBe(canonical("Uses Neovim as the editor"))
    })
  ))

test("memories: another owner's notes about themselves never reach this one; keywords find other wordings", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const mine = (yield* r.addMemory({ scope: "user", text: "Lives in Berlin", keywords: "city home address relocated", state: "active", origin: "auto", chatId: null }))!
      yield* r.addMemory({ scope: "user", text: "Bob's canary note", state: "active", origin: "manual", chatId: null, owner: "bob" })
      yield* r.addMemory({ scope: "user", text: "Bob is waiting", state: "pending", origin: "auto", chatId: null, owner: "bob" })
      expect((yield* r.activeMemories(["user"])).map((m) => m.text)).toEqual(["Lives in Berlin"])
      expect(yield* r.searchMemories(["user"], "canary", [], 5)).toEqual([])
      expect((yield* r.memories("local")).map((m) => m.text)).toEqual(["Lives in Berlin"])
      expect((yield* r.activeMemories(["user"], "fact", "bob")).map((m) => m.text)).toEqual(["Bob's canary note"])
      // A question in other words: the keywords hold "address", the text doesn't.
      expect((yield* r.searchMemories(["user"], "what's my address?", [], 5)).map((m) => m.id)).toEqual([mine.id])
      // Marked essential: it says so, and keeps its keywords out of the contract.
      const marked = (yield* r.updateMemory(mine.id, { essential: true }))!
      expect(marked.essential).toBe(true)
      expect("keywords" in marked).toBe(false)
    })
  ))

test("a project's folder has a colour, and none again", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "P", brief: "" })
      yield* r.updateProject(p.id, { color: "coral" })
      expect((yield* r.projects())[0]?.color).toBe("coral")
      expect((yield* r.updateProject(p.id, { name: "Q" }))?.color).toBe("coral")
      expect((yield* r.updateProject(p.id, { color: null }))?.color).toBeNull()
    })
  ))

test("chats: members in order, and cascade when the project is deleted", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "P", brief: "" })
      const a = yield* r.createAgent({ name: "Dev", instructions: "", model: "x/y" })
      const b = yield* r.createAgent({ name: "Rev", instructions: "", model: "x/y" })
      const c = yield* r.createChat({ projectId: p.id, agentIds: [b.id, a.id, b.id], model: "x/y" })
      expect(c.agentIds).toEqual([b.id, a.id])
      yield* r.addMessage({ chatId: c.id, role: "user", agentId: null, text: "hi", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      expect((yield* r.messages(c.id)).map((m) => m.text)).toEqual(["hi"])
      yield* r.removeProject(p.id)
      expect(yield* r.chat(c.id)).toBeUndefined()
      expect((yield* r.agents()).length).toBe(2) // agents belong to the workspace (spec 041): they stay
    })
  ))

test("the MVP database (user_version 2) is adopted: backup made, data kept, migration 3 applied", async () => {
  const dir = join(tmpdir(), `zorel-mig-${crypto.randomUUID()}`)
  const path = join(dir, "zorel.db")
  require("node:fs").mkdirSync(dir)
  const old = new Database(path)
  old.transaction(() => {
    for (const s of LEGACY_MIGRATIONS.slice(0, 2)) old.run(s)
    old.run("PRAGMA user_version = 2")
  })()
  old.run("INSERT INTO projects VALUES ('p', 'P', '', 1)")
  old.run("INSERT INTO agents VALUES ('a', 'p', 'Dev', '', 'x/y', 1)")
  old.run("INSERT INTO chats (id, project_id, agent_id, title, model, created_at) VALUES ('c', 'p', 'a', 'T', 'x/y', 1)")
  old.run("INSERT INTO memories (id, scope, text, normalized, state, origin, created_at, confirmed_at) VALUES ('m', 'user', 'Likes to deploy on Fridays', 'x', 'active', 'manual', 1, 1)")
  old.close()

  await run(path, (r) =>
    Effect.gen(function* () {
      expect((yield* r.chat("c"))!.agentIds).toEqual(["a"])
      expect(yield* r.memory("m")).toMatchObject({ kind: "fact", title: "" })
      expect((yield* r.searchMemories(["user"], "deploy", [], 5)).map((m) => m.id)).toEqual(["m"])
    })
  )
  const backups = readdirSync(join(dir, "backups"))
  expect(backups).toHaveLength(1)
  expect(new Database(join(dir, "backups", backups[0]!)).query("SELECT count(*) AS n FROM chats").get()).toEqual({ n: 1 })

  // Second open: nothing pending, no new backup.
  await run(path, (r) => r.projects())
  expect(readdirSync(join(dir, "backups"))).toHaveLength(1)
  rmSync(dir, { recursive: true })
  expect(existsSync(dir)).toBe(false)
})

test("backup: one a day even with no pending migration, and only the 7 newest stay", async () => {
  const dir = join(tmpdir(), `zorel-bk-${crypto.randomUUID()}`)
  const path = join(dir, "zorel.db")
  require("node:fs").mkdirSync(join(dir, "backups"), { recursive: true })
  await run(path, (r) => r.projects()) // new database: nothing to do
  // 8 old backups (over a day old): the next boot makes today's and deletes the excess
  const old = new Date(Date.now() - 3 * 24 * 60 * 60_000)
  for (let i = 0; i < 8; i++) {
    const f = join(dir, "backups", `zorel-2020-01-0${i + 1}T00-00-00-000Z.db`)
    require("node:fs").writeFileSync(f, "")
    require("node:fs").utimesSync(f, old, old)
  }
  writeFileSync(join(dir, "backups", "zorel-2099-01-01T00-00-00-000Z.db.part"), "cut short") // Zorel was killed while copying
  expect(backupsOf(dir)).toHaveLength(8) // never taken for the newest backup
  await run(path, (r) => r.projects())
  const files = readdirSync(join(dir, "backups")).sort()
  expect(files).toHaveLength(7)
  expect(files.at(-1)!.startsWith("zorel-2026") || files.at(-1)! > "zorel-2020-01-08").toBe(true)
  rmSync(dir, { recursive: true })
})

test("a memory about the person only reaches its owner; a project's, the project", async () => {
  const dir = join(tmpdir(), `zorel-aud-${crypto.randomUUID()}`)
  const path = join(dir, "zorel.db")
  require("node:fs").mkdirSync(dir)
  await run(path, (r) =>
    Effect.gen(function* () {
      yield* r.addMemory({ scope: "user", text: "Prefers Biome", state: "active", origin: "manual", chatId: null, owner: "local" })
      yield* r.addMemory({ scope: "project:p", text: "Deploy on Vercel", state: "active", origin: "manual", chatId: null })
    })
  )
  // owner/audience aren't in the public contract yet (D17 seams): check directly in the database
  const rows = new Database(path, { readonly: true }).query("SELECT scope, owner, audience FROM memories ORDER BY scope").all()
  expect(rows).toEqual([
    { scope: "project:p", owner: "local", audience: "project" },
    { scope: "user", owner: "local", audience: "owner" }
  ])
  rmSync(dir, { recursive: true })
})

test("agent versions: one per real change, with who made it; deleting the agent drops them", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const a = yield* r.createAgent({ name: "Dev", instructions: "v1", model: "x/y" })
      yield* r.updateAgent(a.id, { instructions: "v2" }, "Lead")
      yield* r.updateAgent(a.id, { instructions: "v2" }) // no change: no version
      yield* r.updateAgent(a.id, { access: "ask" })
      const vs = yield* r.agentVersions(a.id)
      expect(vs.map((v) => [v.n, v.by, v.profile.instructions, v.profile.access])).toEqual([
        [3, "you", "v2", "ask"],
        [2, "Lead", "v2", "workspace"],
        [1, "you", "v1", "workspace"]
      ])
      yield* r.removeAgent(a.id)
      expect(yield* r.agentVersions(a.id)).toEqual([])
    })
  ))

test("resume after limit: due chats only, cleared by setting null", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const a = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const b = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      yield* r.setResumeAt(a.id, 1000)
      yield* r.setResumeAt(b.id, 5000)
      expect((yield* r.dueResumes(2000)).map((c) => c.id)).toEqual([a.id])
      yield* r.updateChat(a.id, { resumeAt: null })
      expect(yield* r.dueResumes(2000)).toEqual([])
      expect((yield* r.chat(b.id))!.resumeAt).toBe(5000)
    })
  ))

test("chat access: null by default, set on create or by patch, cleared with null, untouched by other patches", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const a = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      expect(a.access).toBeNull() // each agent's own level
      const b = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y", access: "ask" })
      expect(b.access).toBe("ask")
      expect((yield* r.updateChat(a.id, { access: "full" }))!.access).toBe("full")
      expect((yield* r.updateChat(a.id, { title: "renamed" }))!.access).toBe("full") // another patch leaves it
      expect((yield* r.updateChat(a.id, { access: null }))!.access).toBeNull() // back to the agents' own
    })
  ))

test("messagesWindow: the n messages before a time, oldest first, never before the summary", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const all = []
      for (const text of ["a", "b", "c", "d", "e"]) {
        all.push(yield* r.addMessage({ chatId: c.id, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 }))
        yield* Effect.sleep("2 millis")
      }
      const texts = (rows: ReadonlyArray<{ text: string }>) => rows.map((m) => m.text)
      expect(texts(yield* r.messagesWindow(c.id, 0, Number.MAX_SAFE_INTEGER, 2))).toEqual(["d", "e"])
      expect(texts(yield* r.messagesWindow(c.id, 0, all[3]!.at, 2))).toEqual(["b", "c"])
      expect(texts(yield* r.messagesWindow(c.id, all[1]!.at, all[3]!.at, 5))).toEqual(["c"])
    })
  ))

test("searchMessages: words in any case or accent, newest first, wildcards are literal", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const add = (text: string) => r.addMessage({ chatId: c.id, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      yield* add("Deploy on Vercel")
      yield* add("the deploy failed with 100% errors")
      yield* add("unrelated")
      expect((yield* r.searchMessages("DEPLOY", [c.id])).map((m) => m.text)).toEqual(["the deploy failed with 100% errors", "Deploy on Vercel"])
      expect((yield* r.searchMessages("100%", [c.id])).length).toBe(1)
      expect(yield* r.searchMessages("_", [c.id])).toEqual([])
      yield* add("Ateliê da Ana [1*]")
      for (const q of ["atelie", "ATELIÊ", "[1*]"]) expect((yield* r.searchMessages(q, [c.id])).length).toBe(1)
      expect(yield* r.searchMessages("a?e", [c.id])).toEqual([])
      // Any alphabet, as it was typed and without its accents.
      yield* add("Świat žena йод Ελλάδα 가나다 が会議 İstanbul हिन्दी")
      for (const q of ["Świat", "swiat", "žena", "ZENA", "йод", "ЙОД", "Ελλάδα", "ελλαδα", "가나다", "が会議", "İstanbul", "istanbul", "हिन्दी"]) expect([q, (yield* r.searchMessages(q, [c.id])).length]).toEqual([q, 1])
      // Only the chats asked for count for the limit: others' newer messages don't push these out.
      const other = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      for (let n = 0; n < 3; n++) yield* r.addMessage({ chatId: other.id, role: "user", agentId: null, text: "deploy", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      expect((yield* r.searchMessages("deploy", [c.id], 2)).length).toBe(2)
      expect(yield* r.searchMessages("deploy", [])).toEqual([])
    })
  ))

test("pages: every edit a version; search by words in scopes; pinned titles", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const a = yield* r.savePage({ scope: "project:p1", title: "Deploy", body: "We deploy on Vercel on Fridays." })
      yield* r.savePage({ id: a.id, scope: a.scope, title: "Deploy", body: "We deploy on Fly.io now." }, "Dev")
      yield* r.savePage({ id: a.id, scope: a.scope, title: "Deploy", body: "We deploy on Fly.io now." }) // no change: no version
      yield* r.savePage({ scope: "project:p2", title: "Other", body: "deploy elsewhere" })
      expect((yield* r.pageVersions(a.id)).map((v) => [v.n, v.by])).toEqual([[2, "Dev"], [1, "you"]])
      expect((yield* r.searchPages(["user", "project:p1"], "fly", 5)).map((p) => p.id)).toEqual([a.id])
      expect(yield* r.searchPages(["project:p1"], "vercel", 5)).toEqual([]) // the old text is only in versions
      expect(yield* r.pinnedPages(["project:p1"])).toEqual([])
      yield* r.pinPage(a.id, true)
      expect((yield* r.pinnedPages(["project:p1"])).map((p) => p.title)).toEqual(["Deploy"])
    })
  ))

test("skills by agent: search and lists hide what's limited to other agents; an agent's own scope and the unlimited ones stay", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "Site", brief: "" })
      const scope = `project:${p.id}`
      const some = (title: string, agents: string[], s = scope) => r.addMemory({ scope: s, kind: "skill", title, text: `${title} steps for deploy`, state: "active", origin: "manual", chatId: null, agents })
      yield* some("Rev deploy", ["rev"])
      yield* some("Shared deploy", [])
      yield* some("Own deploy", ["other"], "agent:dev") // the agent scope isn't limited by the list
      const titles = (xs: ReadonlyArray<{ title: string }>) => xs.map((m) => m.title).sort()
      const scopes = [scope, "agent:dev"]
      expect(titles(yield* r.activeMemories(scopes, "skill", undefined, "rev"))).toEqual(["Own deploy", "Rev deploy", "Shared deploy"])
      expect(titles(yield* r.activeMemories(scopes, "skill", undefined, "dev"))).toEqual(["Own deploy", "Shared deploy"])
      expect(titles(yield* r.activeMemories(scopes, "skill", undefined, null))).toEqual(["Own deploy", "Shared deploy"])
      expect(titles(yield* r.activeMemories(scopes, "skill"))).toEqual(["Own deploy", "Rev deploy", "Shared deploy"]) // no agent given: unfiltered
      expect(titles(yield* r.searchMemories(scopes, "deploy", [], 10, "skill", undefined, "dev"))).toEqual(["Own deploy", "Shared deploy"])
      expect(titles(yield* r.searchMemories(scopes, "deploy", [], 10, "skill", undefined, "rev"))).toEqual(["Own deploy", "Rev deploy", "Shared deploy"])
      // only a skill can be limited
      const fact = (yield* r.addMemory({ scope, text: "A fact", state: "active", origin: "manual", chatId: null, agents: ["rev"] }))!
      expect(fact.agents).toEqual([])
      // editing the list
      const rev = (yield* r.activeMemories([scope], "skill")).find((m) => m.title === "Rev deploy")!
      yield* r.updateMemory(rev.id, { agents: [] })
      expect(titles(yield* r.activeMemories([scope], "skill", undefined, "dev"))).toEqual(["Rev deploy", "Shared deploy"])
    })
  ))

// Pages as Markdown files: the folder is the truth, the rows index it.
const runWithPages = <A>(dir: string, f: (r: typeof Store.Service) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(Store.layer(":memory:", dir)))))

test("pages as files: written, renamed, pinned and removed through Zorel; edits, new files and deletes from outside come back", () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-pages-"))
  const at = (f: string) => join(dir, ...f.split("/"))
  return runWithPages(dir, (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "Zorel App", brief: "" })
      const scope = `project:${p.id}`
      const a = yield* r.savePage({ scope, title: "Deploy runbook", body: "1. bun test" })
      expect(a.file).toBe("projects/zorel-app/Deploy runbook.md")
      expect(readFileSync(at(a.file!), "utf8")).toBe(`---\nid: ${a.id}\nscope: ${scope}\npinned: false\n---\n1. bun test\n`)

      // Renamed: the file follows; a name that can't be a file name keeps the title in the front matter.
      const b = yield* r.savePage({ id: a.id, scope, title: "Deploy: prod/staging", body: "1. bun test" })
      expect(b.file).toBe("projects/zorel-app/Deploy prod staging.md")
      expect(existsSync(at(a.file!))).toBe(false)
      expect(readFileSync(at(b.file!), "utf8")).toContain('title: "Deploy: prod/staging"')
      yield* r.pinPage(a.id, true)
      expect(readFileSync(at(b.file!), "utf8")).toContain("pinned: true")
      expect(yield* r.syncPages(true)).toEqual({ imported: 0, updated: 0, written: 0, removed: 0 }) // our own writes: nothing to do

      // Edited in an editor: the page takes it, as a version by "outside".
      writeFileSync(at(b.file!), readFileSync(at(b.file!), "utf8").replace("1. bun test", "1. bun test\n2. tag"))
      expect((yield* r.syncPages(true)).updated).toBe(1)
      expect((yield* r.page(a.id))!.body).toBe("1. bun test\n2. tag")
      expect((yield* r.pageVersions(a.id))[0]!.by).toBe("outside")

      // A new file in you/: a page about the user, with an id and scope written into it.
      mkdirSync(at("you"), { recursive: true })
      writeFileSync(at("you/Writing style.md"), "Short sentences.")
      expect((yield* r.syncPages(true)).imported).toBe(1)
      const style = (yield* r.pages()).find((x) => x.title === "Writing style")!
      expect(style).toMatchObject({ scope: "user", body: "Short sentences." })
      expect(readFileSync(at("you/Writing style.md"), "utf8")).toContain(`id: ${style.id}`)

      // Moved and renamed outside: still the same page (its id), at its new place.
      mkdirSync(at("projects/zorel-app/ops"), { recursive: true })
      renameSync(at(b.file!), at("projects/zorel-app/ops/Release.md"))
      yield* r.syncPages(true)
      expect((yield* r.page(a.id))).toMatchObject({ title: "Deploy: prod/staging", file: "projects/zorel-app/ops/Release.md" })

      // Deleted while watched: the page goes. At start, a missing file is written again instead.
      rmSync(at("you/Writing style.md"))
      expect((yield* r.syncPages(false)).written).toBe(1)
      expect(existsSync(at("you/Writing style.md"))).toBe(true)
      rmSync(at("you/Writing style.md"))
      expect((yield* r.syncPages(true)).removed).toBe(1)
      expect(yield* r.page(style.id)).toBeUndefined()

      // Removing the project removes its pages' files.
      yield* r.removeProject(p.id)
      expect(existsSync(at("projects/zorel-app/ops/Release.md"))).toBe(false)
    })
  ).finally(() => rmSync(dir, { recursive: true, force: true }))
})

test("memory map: a fact's entities are found by name, alias or close spelling; a project's facts hang off its point; forgotten facts leave the map", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "Zorel", brief: "" })
      const scope = `project:${p.id}`
      const known = [{ id: p.id, name: "Zorel", type: "project" as const }]
      const add = (text: string, state: "active" | "pending" = "active") => Effect.map(r.addMemory({ scope, text, state, origin: "auto", chatId: null }), (m) => m!)
      const a = yield* add("Deploys go to Vercel on Fridays")
      yield* r.linkMemory(a.id, scope, { entities: [{ name: "Deploy", type: "subject" }, { name: "Vercel", type: "concept" }], relations: [["Deploy", "goes to", "Vercel"]] }, known)
      const b = yield* add("Previews run on vercel.com for every PR", "pending")
      yield* r.linkMemory(b.id, scope, { entities: [{ name: "vercel.com", type: "concept" }, { name: "Previews", type: "subject" }], relations: [] }, known)
      const c = yield* add("The landing copy is short")
      yield* r.linkMemory(c.id, "user", { entities: [{ name: "Vercel", type: "concept" }], relations: [] }) // another scope: its own Vercel

      const map = yield* r.entitiesIn([scope])
      const byName = (n: string) => map.find((e) => e.name === n)!
      expect(map.map((e) => e.name).sort()).toEqual(["Deploy", "Previews", "Vercel", "Zorel"])
      expect(byName("Zorel")).toMatchObject({ type: "project", facts: 2 }) // the project's point holds both facts
      expect(byName("Vercel")).toMatchObject({ type: "concept", facts: 2, weight: 2 }) // "vercel.com" is the same Vercel
      expect(byName("Previews").pending).toBe(1) // only a pending fact mentions it
      expect((yield* r.entitiesIn(["user"])).map((e) => e.name)).toEqual(["Vercel"]) // maps don't mix

      yield* r.updateMemory(b.id, { state: "forgotten" })
      expect((yield* r.entitiesIn([scope])).map((e) => e.name).sort()).toEqual(["Deploy", "Vercel", "Zorel"])
    })
  ))

test("same name: one spelling holds the other whole, or most letter pairs match; short names must be equal", () => {
  expect(sameName("vercel", "vercel com")).toBe(true)
  expect(sameName("postgres", "postgresql")).toBe(true) // Dice on letter pairs
  expect(sameName("deploy", "deployment")).toBe(false) // not a whole word inside, too few shared pairs
  expect(sameName("ai", "ai sdk")).toBe(false) // short: exact only
})

test("recall by association finds a fact its words don't (the measure for A2): deploy → Vercel → its build rule", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const p = yield* r.createProject({ name: "Shop", brief: "" })
      const scope = `project:${p.id}`
      const fact = (text: string, entities: string[], relations: Array<[string, string, string]> = []) =>
        Effect.gen(function* () {
          const m = (yield* r.addMemory({ scope, text, state: "active", origin: "manual", chatId: null }))!
          yield* r.linkMemory(m.id, scope, { entities: entities.map((name) => ({ name, type: "concept" as const })), relations }, [])
          return m
        })
      const deploy = yield* fact("Deploys go to Vercel on Fridays", ["Deploy", "Vercel"], [["Deploy", "goes to", "Vercel"]])
      const build = yield* fact("Builds need NODE_VERSION 22 set in the dashboard", ["Vercel", "Node"]) // never says "deploy"
      yield* fact("Lunch is at noon", ["Lunch"])
      const query = "how do we deploy?"
      const byWords = (yield* r.searchMemories([scope], query, [], 5)).map((m) => m.id)
      expect(byWords).toContain(deploy.id)
      expect(byWords).not.toContain(build.id) // its words don't match
      const recalled = (yield* recall(r, [scope], query, [])).facts.map((m) => m.text)
      expect(recalled).toContain("Builds need NODE_VERSION 22 set in the dashboard") // association does
      expect(recalled).not.toContain("Lunch is at noon")
    })
  ))

test("aliases and categories let a question in other words reach the fact (paraphrase without embeddings)", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const m = (yield* r.addMemory({ scope: "user", text: "Drinks green tea in the morning", state: "active", origin: "auto", chatId: null }))!
      yield* r.linkMemory(m.id, "user", mappedOf([{ name: "Green tea", type: "concept", aliases: ["chá verde"], category: "Beverage" }], []))
      expect((yield* r.searchMemories(["user"], "which hot beverage do I like?", [], 5)).length).toBe(0) // its words don't match
      expect((yield* recall(r, ["user"], "which hot beverage do I like?", [])).facts.map((x) => x.id)).toEqual([m.id]) // its category does
      expect((yield* recall(r, ["user"], "quero um chá verde?", [])).facts.map((x) => x.id)).toEqual([m.id]) // and its other name
    })
  ))

test("a bridge between two projects' points: on both maps, and recall crosses it to that point's own facts only", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const add = (scope: string, text: string, ents: Array<{ name: string; type: "concept" | "subject" }>, rels: Array<[string, string, string]> = []) =>
        Effect.gen(function* () {
          const m = (yield* r.addMemory({ scope, text, state: "active", origin: "auto", chatId: null }))!
          yield* r.linkMemory(m.id, scope, mappedOf(ents, rels))
          return m
        })
      yield* add("project:a", "Billing runs on Stripe", [{ name: "Billing", type: "subject" }, { name: "Stripe", type: "concept" }], [["Billing", "runs on", "Stripe"]])
      const webhooks = yield* add("project:b", "Stripe webhooks need the signing secret", [{ name: "Stripe", type: "concept" }, { name: "Webhooks", type: "concept" }])
      const unrelated = yield* add("project:b", "Webhooks retry three times", [{ name: "Webhooks", type: "concept" }, { name: "Retry", type: "concept" }])
      const pointIn = (scope: string) => Effect.map(r.entitiesIn([scope]), (es) => es.find((e) => e.name === "Stripe")!.id)
      const [a, b] = [yield* pointIn("project:a"), yield* pointIn("project:b")]
      const before = (yield* recall(r, ["user", "project:a"], "how is billing set up?", [])).facts.map((m) => m.id)
      expect(before).not.toContain(webhooks.id)
      yield* r.connectEntities(b, a)
      expect((yield* r.bridgesOf([a])).others.map((o) => o.id)).toEqual([b])
      const after = (yield* recall(r, ["user", "project:a"], "how is billing set up?", [])).facts.map((m) => m.id)
      expect(after).toContain(webhooks.id) // the other side's point's own fact
      expect(after).not.toContain(unrelated.id) // not the rest of that project's map
      yield* r.disconnectEntities(a, b)
      expect((yield* r.bridgesOf([a])).links).toEqual([])
      yield* r.connectEntities(a, b)
      const project = yield* r.createProject({ name: "B", brief: "" })
      yield* r.linkMemory(webhooks.id, `project:${project.id}`, mappedOf([{ name: "Gone", type: "concept" }], []))
      expect((yield* r.entitiesIn([`project:${project.id}`])).length).toBe(1)
      yield* r.removeProject(project.id)
      expect((yield* r.entitiesIn([`project:${project.id}`])).length).toBe(0) // a removed project takes its map along
    })
  ))

test("the map's sleep: orphan points go, twins of one map merge (facts, relations, bridges)", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const add = (scope: string, text: string, ents: Array<{ name: string; type: "concept" | "subject"; aliases?: string[] }>, rels: Array<[string, string, string]> = []) =>
        Effect.gen(function* () {
          const m = (yield* r.addMemory({ scope, text, state: "active", origin: "auto", chatId: null }))!
          yield* r.linkMemory(m.id, scope, mappedOf(ents, rels))
          return m
        })
      const names = (scope: string) => Effect.map(r.entitiesIn([scope]), (es) => es.map((e) => e.name).sort())
      // "PG" is its own point until a later fact calls Postgres "pg": then they're twins.
      const first = yield* add("project:a", "PG needs the token", [{ name: "PG", type: "concept" }, { name: "Token", type: "concept" }], [["PG", "needs", "Token"]])
      yield* add("project:a", "Data lives in Postgres", [{ name: "Postgres", type: "concept", aliases: ["pg"] }, { name: "Data", type: "subject" }], [["Data", "lives in", "Postgres"]])
      yield* add("project:a", "Postgres runs on Fridays backups", [{ name: "Postgres", type: "concept" }])
      const other = yield* add("project:b", "Releases go out on deploy day", [{ name: "Release", type: "concept" }])
      const pg = (yield* r.entitiesIn(["project:a"])).find((e) => e.name === "PG")!.id
      yield* r.connectEntities(pg, (yield* r.entitiesIn(["project:b"]))[0]!.id)
      yield* add("project:c", "Stays", [{ name: "Kept", type: "concept" }])
      const kept = (yield* r.entitiesIn(["project:c"]))[0]!.id
      yield* r.connectEntities(pg, kept)
      yield* r.removeMemory(other.id) // its point is left with no fact
      expect(yield* r.sleepMap()).toEqual({ removed: 1, merged: 1 })
      expect(yield* names("project:a")).toEqual(["Data", "Postgres", "Token"])
      expect(yield* names("project:b")).toEqual([])
      const map = yield* r.entitiesIn(["project:a"])
      const postgres = map.find((e) => e.name === "Postgres")!
      expect(postgres.memory_ids.split(",")).toContain(first.id) // the twin's fact moved over
      expect((yield* r.linksAmong(map.map((e) => e.id))).map((l) => l.rel)).toContain("needs") // and its relation
      expect((yield* r.bridgesOf([postgres.id])).others.map((o) => o.id)).toEqual([kept]) // and its bridge
      expect(yield* r.sleepMap()).toEqual({ removed: 0, merged: 0 })
    })
  ))

test("twins: another name or a plural, never a close spelling nor a longer name holding it", () => {
  const p = (normalized: string, aliases: string[] = []) => ({ normalized, aliases })
  expect(twins(p("postgres", ["pg"]), p("pg"))).toBe(true)
  expect(twins(p("deploys"), p("deploy"))).toBe(true)
  // Look-alikes that are different things: a merge can't be undone, so spelling alone never merges.
  expect(twins(p("react"), p("preact"))).toBe(false)
  expect(twins(p("python 2"), p("python 3"))).toBe(false)
  expect(twins(p("kubernetes"), p("kubernets"))).toBe(false)
  expect(twins(p("memory"), p("memory map"))).toBe(false)
  expect(twins(p("bus"), p("bu"))).toBe(false)
})

test("recall brings what was said in the project's other chats, never another project's, the window, a secret or a forgotten fact", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const P = yield* r.createProject({ name: "P", brief: "" })
      const Q = yield* r.createProject({ name: "Q", brief: "" })
      const say = (chatId: string, text: string) => r.addMessage({ chatId, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      const said = [
        ["The staging password rotates every 30 days", "how often does the staging password rotate?"],
        ["Billing deploys to Fly.io from the release branch", "where does billing deploy?"],
        ["Postgres backups run nightly at 03:00 UTC", "when do the postgres backups run?"],
        ["Image uploads are capped at 12 megabytes by the CDN", "what is the image upload cap?"],
        ["The mobile app supports Android 10 and newer", "which Android versions does the mobile app support?"],
        ["Customer emails go through Postmark", "do customer emails use Postmark?"],
        ["The search cluster namespace is search-prod-eu", "what is the search cluster namespace?"],
        ["Invoices are kept for seven years", "how long are invoices kept?"],
        ["Headings use the Söhne font", "which font do headings use?"],
        ["Checkout saturates at 1,800 requests per second", "when does checkout saturate?"]
      ] as const
      const seed = (projectId: string) =>
        Effect.gen(function* () {
          const c = (yield* r.createChat({ projectId, agentIds: [], model: "x/y", title: "Ops notes" }))!
          for (const [text] of said) yield* say(c.id, text)
          return c
        })
      const a = yield* seed(P.id)
      const inP = (yield* r.createChat({ projectId: P.id, agentIds: [], model: "x/y" }))!
      const inQ = (yield* r.createChat({ projectId: Q.id, agentIds: [], model: "x/y" }))!
      const ask = (chatId: string, projectId: string, q: string) => recall(r, ["user", `project:${projectId}`], q, [], { projectId, chatId, after: 0 })
      let found = 0
      for (const [text, q] of said) if ((yield* ask(inP.id, P.id, q)).excerpts.some((e) => e.chatId === a.id && text.includes(e.text.replace(/…/g, "").trim().slice(0, 20)))) found++
      expect(found).toBeGreaterThanOrEqual(9)
      let leaked = 0
      for (const [, q] of said) leaked += (yield* ask(inQ.id, Q.id, q)).excerpts.length
      expect(leaked).toBe(0) // P's chat never reaches Q
      const first = (yield* ask(inP.id, P.id, said[0][1])).excerpts[0]!
      expect(first).toMatchObject({ chatTitle: "Ops notes", author: "user" })
      // This chat's own messages after `after` are in the window: never recalled.
      yield* say(inP.id, "The kiwi deploy uses blue green")
      expect((yield* ask(inP.id, P.id, "kiwi")).excerpts).toEqual([])
      // A message holding a credential, or a forgotten fact's text, never comes back.
      yield* say(a.id, "The walrus admin password is Hunter2!Walrus") // gitleaks:allow (fake)
      expect((yield* ask(inP.id, P.id, "walrus admin")).excerpts).toEqual([])
      const old = (yield* r.addMemory({ scope: `project:${P.id}`, text: "Invoices are kept for seven years", state: "active", origin: "auto", chatId: null }))!
      yield* r.updateMemory(old.id, { state: "forgotten" })
      expect((yield* ask(inP.id, P.id, "how long are invoices kept?")).excerpts).toEqual([])
      // Deleting the chat removes what it said.
      yield* r.removeChat(a.id)
      expect((yield* ask(inP.id, P.id, said[1][1])).excerpts).toEqual([])
    })
  ))

test("recall fuses its sources: a fact found by the map and by its words outranks one found by words alone", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const scope = "project:p"
      const both = (yield* r.addMemory({ scope, text: "Deploys use the deploy script on Vercel", state: "active", origin: "auto", chatId: null }))!
      yield* r.linkMemory(both.id, scope, mappedOf([{ name: "Deploy", type: "subject" }], []))
      const words = (yield* r.addMemory({ scope, text: "Deploy deploy deploy checklist lives in the wiki", state: "active", origin: "auto", chatId: null }))!
      const got = (yield* recall(r, [scope], "how do we deploy?", [])).ranked.map((x) => x.id)
      expect(got.indexOf(both.id)).toBeLessThan(got.indexOf(words.id))
      expect(got).toContain(words.id)
    })
  ))

test("recall by meaning: a fact sharing no word with the question comes back, never another project's; without a model, nothing changes", async () => {
  // A fake model: words of one idea point the same way.
  const ideas = [["penicillin", "antibiotic", "allergic"], ["volvo", "car", "drive"]]
  const vec = (t: string) => {
    const v = new Float32Array(3)
    for (const w of t.toLowerCase().split(/\W+/)) {
      const i = ideas.findIndex((xs) => xs.includes(w))
      if (i >= 0) v[i]! += 1
    }
    if (!v.some(Boolean)) v[2] = 1 // about nothing we know
    const n = Math.hypot(...v) || 1
    return v.map((x) => x / n)
  }
  try {
    await run(":memory:", (r) =>
      Effect.gen(function* () {
        const pen = (yield* r.addMemory({ scope: "project:p", text: "Is allergic to penicillin", state: "active", origin: "auto", chatId: null }))!
        yield* r.addMemory({ scope: "project:q", text: "Drives a Volvo", state: "active", origin: "auto", chatId: null })
        const ask = (q: string) => recall(r, ["user", "project:p"], q, []).pipe(Effect.map((x) => x.facts.map((m) => m.id)))
        setEmbedder(undefined)
        expect(yield* ask("which antibiotic can't I take?")).toEqual([]) // no model: words and map only
        setEmbedder(async (ts) => ts.map(vec))
        yield* ask("which antibiotic can't I take?") // queues the facts' vectors
        yield* settled
        expect(yield* ask("which antibiotic can't I take?")).toEqual([pen.id])
        expect(yield* ask("what car do I own?")).toEqual([]) // project q's fact never comes
      })
    )
  } finally {
    setEmbedder(undefined)
  }
})

test("routine runs (spec 012): old finished runs go, the newest 50 of each routine and unfinished ones stay", () =>
  run(":memory:", (store) =>
    Effect.gen(function* () {
      const agent = yield* store.createAgent({ name: "Keeper", instructions: "", model: "a/m" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "a/m" })
      const r = yield* store.createRoutine({ agentId: agent.id, chatId: chat.id, name: "R", prompt: "p", cron: null, token: null, nextRunAt: null, watch: null })
      expect(r).toMatchObject({ onDayStart: false, lookFirst: false, delivery: { channels: ["notify"] }, tell: "something", urgent: false })
      for (let i = 0; i < 60; i++) yield* store.addRun({ routineId: r.id, trigger: "schedule", state: "done" })
      const queued = yield* store.addRun({ routineId: r.id, trigger: "webhook", state: "queued", payload: { n: 1 } })
      yield* store.pruneRoutineRuns(Date.now() + 3_600_000) // everything counts as old (the store's clock runs ahead within a ms)
      const left = yield* store.routineRunsOf(r.id, undefined, 100)
      expect(left).toHaveLength(51)
      expect(left.some((x) => x.id === queued.id)).toBe(true)
      expect(yield* store.countQueued(r.id)).toBe(1)
    })
  ))

test("approvals: a proposal to create agents is kept as data and read back with the card", () =>
  run(join(mkdtempSync(join(tmpdir(), "zorel-approval-")), "z.db"), (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
      const agent = { name: "Rex", title: "Reviewer", description: "", instructions: "Review.", model: "x/y", access: "workspace", permissions: { web: true, browser: false, grants: {}, always: [] }, scope: "global", reason: "" } as const
      const proposal = { kind: "create", agents: [agent] } as const
      const a = yield* r.addApproval({ chatId: c.id, turnId: turn.id, stepId: null, agentId: null, kind: "tool", tool: "zorel_create_agent", summary: "s", args: "name: Rex", cwd: null, alwaysKey: null, proposal, expiresAt: Date.now() + 60_000 })
      const [open] = yield* r.openApprovals(c.id)
      expect(open?.id).toBe(a.id)
      expect(open?.proposal).toEqual(proposal)
    })
  ))

test("the answers given in a chat come back with it: what, how and by whom, not the open ones nor questions", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
      const ask = (kind: "command" | "question", args: string) => r.addApproval({ chatId: c.id, turnId: turn.id, stepId: null, agentId: null, kind, tool: "Bash", summary: "s", args, cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 })
      const [yes, late, asked] = [yield* ask("command", "x".repeat(3000)), yield* ask("command", "b"), yield* ask("question", "c")]
      yield* ask("command", "still open")
      yield* r.resolveApproval(yes.id, "approved", "go", "user")
      yield* r.setApprovalDecider(yes.id, "bia")
      yield* r.resolveApproval(asked.id, "approved", "8080", "user")
      expect(yield* r.decidedApprovals(c.id)).toMatchObject([{ approval: { id: yes.id, args: "x".repeat(2000) }, outcome: "approved", reason: "go", personId: "bia" }])
      yield* r.resolveApproval(late.id, "expired", null, "expiry")
      expect((yield* r.decidedApprovals(c.id)).map((d) => d.outcome).sort()).toEqual(["approved", "expired"])
    })
  ))

test("a person's live turns are the queued or running ones they started (a person leaving ends them)", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const mine = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0, personId: "bia" })
      yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0, personId: "ana" })
      expect((yield* r.liveTurnsOf("bia")).map((t) => t.id)).toEqual([mine.id])
      expect(yield* r.liveTurnsOf("cris")).toEqual([])
    })
  ))

test("approvals: plain words and the preview are kept with the card; an unanswered one stays listed for the window asked", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
      const card = { chatId: c.id, turnId: turn.id, stepId: null, agentId: null, kind: "command", tool: "Bash", summary: "Run ls", args: "ls", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 } as const
      const words = { title: { key: "approval.titles.command" }, consequence: { key: "approval.consequences.command" }, actionLabel: { key: "approval.actions.run" } }
      const a = yield* r.addApproval({ ...card, words, preview: "ls" })
      expect(a).toMatchObject({ ...words, preview: "ls" })
      expect(a.outcome).toBeUndefined()
      const older = yield* r.addApproval(card) // a card from before the words: none of them
      expect([older.title, older.preview]).toEqual([undefined, undefined])
      const answered = yield* r.addApproval(card)

      const before = Date.now() - 1
      yield* r.resolveApproval(a.id, "expired", null, "expiry")
      yield* r.resolveApproval(answered.id, "denied", null, "user")
      const expired = yield* r.expiredApprovals(before)
      expect(expired.map((x) => x.id)).toEqual([a.id]) // denied is not expired
      expect(expired[0]).toMatchObject({ outcome: "expired", title: words.title, preview: "ls" })
      expect(expired[0]!.decidedAt).toBeGreaterThan(before)
      expect(yield* r.expiredApprovals(Date.now() + 60_000)).toEqual([]) // outside the window (the store's clock only moves forward)
      expect((yield* r.openApprovals(c.id)).map((x) => x.id)).toEqual([older.id])
    })
  ))

test("chats: the preview says who wrote it, an agent's reply or the person (null)", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const ana = yield* r.createAgent({ name: "Ana", instructions: "", model: "x/y" })
      const c = yield* r.createChat({ projectId: null, agentIds: [ana.id], model: "x/y" })
      expect((yield* r.chat(c.id))!.previewAgentId).toBeNull() // nothing written yet
      const say = (role: "user" | "assistant", text: string) =>
        r.addMessage({ chatId: c.id, role, agentId: role === "assistant" ? ana.id : null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
      yield* say("user", "Publish the post")
      expect((yield* r.chat(c.id))!.previewAgentId).toBeNull()
      yield* Effect.sleep("2 millis") // the last message is the one with the latest time
      yield* say("assistant", "Done, it's live.")
      const listed = (yield* r.chats()).find((x) => x.id === c.id)!
      expect([listed.preview, listed.previewAgentId]).toEqual(["Done, it's live.", ana.id])
    })
  ))

test("steps: an edit's line is kept and read back; a step with no line has none", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
      const base = { turnId: turn.id, kind: "edit" as const, title: "Edit a.ts", detail: "a.ts", tool: null, files: ["a.ts"], status: "running" as const }
      yield* r.addStep({ ...base, line: 42 })
      yield* r.addStep({ ...base, title: "Edit b.ts", files: ["b.ts"] })
      const found = yield* r.stepsOf([turn.id]) // by title: two steps can share a start time
      expect(found.find((x) => x.title === "Edit a.ts")).toMatchObject({ line: 42 })
      expect("line" in found.find((x) => x.title === "Edit b.ts")!).toBe(false) // absent, not null: the contract's optional field
    })
  ))

test("steps: tool and args are stored when the step starts, secrets masked, and never reach the wire shape", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
      const s = yield* r.addStep({ turnId: turn.id, kind: "tool", title: "Call", detail: "", tool: "srv_call", files: [], status: "running", args: JSON.stringify({ q: "x", note: "the password is hunter2hunter2" }) })
      const row = (yield* r.stepRowsOf(turn.id)).find((x) => x.id === s.id)
      expect([row?.status, row?.tool]).toEqual(["running", "srv_call"])
      expect(row?.args).toContain('"q":"x"')
      expect(row?.args).not.toContain("hunter2")
      expect("args" in (yield* r.stepsOf([turn.id]))[0]!).toBe(false)
      const bare = yield* r.addStep({ turnId: turn.id, kind: "read", title: "Read", tool: "read", files: [], status: "running" })
      expect((yield* r.stepRowsOf(turn.id)).find((x) => x.id === bare.id)?.args).toBe("") // a step with no params
    })
  ))

test("deleting an agent takes its id out of the agent lists of projects", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const gone = yield* r.createAgent({ name: "Gone", instructions: "x", model: "x/y" })
      const kept = yield* r.createAgent({ name: "Kept", instructions: "y", model: "x/y" })
      const p = yield* r.createProject({ name: "app", brief: "", path: null })
      yield* r.updateProject(p.id, { agentIds: [gone.id, kept.id] })
      yield* r.removeAgent(gone.id)
      expect((yield* r.project(p.id))!.agentIds).toEqual([kept.id])
    })
  ))

// Spec 027: a task is stored open or closed with the last report's outcome; "done" closes it, the person can close,
// drop or reopen it, and the lists filter by project and by chat.
test("tasks: open, reported, closed and reopened; lists filter by chat and project, closed ones page", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const lead = yield* r.createAgent({ name: "Lead", instructions: "x", model: "x/y" })
      const dev = yield* r.createAgent({ name: "Dev", instructions: "y", model: "x/y" })
      const p = yield* r.createProject({ name: "app", brief: "", path: null })
      const other = yield* r.createProject({ name: "other", brief: "", path: null })
      const origin = yield* r.createChat({ projectId: p.id, agentIds: [lead.id], model: "x/y" })
      const elsewhere = yield* r.createChat({ projectId: other.id, agentIds: [lead.id], model: "x/y" })
      const hand = yield* r.createChat({ projectId: p.id, agentIds: [dev.id], model: "x/y", taskOf: origin.id, parentId: origin.id })
      const t = yield* r.createTask({ chatId: origin.id, taskChatId: hand.id, agentId: dev.id, byAgentId: lead.id, title: "Do it" })
      const planned = yield* r.createTask({ chatId: elsewhere.id, taskChatId: null, agentId: dev.id, byAgentId: null, title: "Elsewhere" })

      const open = yield* r.tasks({ open: true, limit: 50 })
      expect(open.map((x) => x.id).sort()).toEqual([t.id, planned.id].sort())
      expect(open.find((x) => x.id === t.id)).toMatchObject({ projectId: p.id, chatTitle: origin.title, closed: null, outcome: null })

      // Every report keeps it open; "done" is Sua vez until the person closes it (spec 030, D8).
      yield* r.reportTask(hand.id, "partial")
      expect((yield* r.task(t.id))).toMatchObject({ closed: null, outcome: "partial" })
      yield* r.reportTask(hand.id, "done")
      expect((yield* r.task(t.id))).toMatchObject({ closed: null, outcome: "done", closedAt: null })
      yield* r.setTaskClosed(t.id, "done")
      const done = (yield* r.task(t.id))!
      expect(done).toMatchObject({ closed: "done", outcome: "done" })
      expect(done.closedAt).not.toBeNull()
      expect((yield* r.tasks({ open: true, limit: 50 })).map((x) => x.id)).toEqual([planned.id])
      expect((yield* r.tasks({ open: false, limit: 50 })).map((x) => x.id)).toEqual([t.id])

      // Reopen keeps the last outcome; a drop closes the task and keeps its outcome too.
      yield* r.setTaskClosed(t.id, null)
      expect(yield* r.task(t.id)).toMatchObject({ closed: null, closedAt: null, outcome: "done" })
      yield* r.setTaskClosed(planned.id, "dropped")
      expect(yield* r.task(planned.id)).toMatchObject({ closed: "dropped" })

      // Filters: by chat, by project; closed ones page by the time they closed.
      expect((yield* r.tasks({ open: true, chatId: origin.id, limit: 50 })).map((x) => x.id)).toEqual([t.id])
      expect((yield* r.tasks({ open: true, projectId: other.id, limit: 50 })).map((x) => x.id)).toEqual([])
      expect((yield* r.tasks({ open: false, limit: 50, before: Number.MAX_SAFE_INTEGER })).map((x) => x.id).sort()).toEqual([planned.id].sort())
      expect(yield* r.tasks({ open: false, limit: 50, before: 0 })).toEqual([])
    })
  ))

test("tasks: deleting one takes the tasks its own chat gave, stops nothing itself, and leaves nothing pointing at them", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const lead = yield* r.createAgent({ name: "Lead", instructions: "x", model: "x/y" })
      const chat = (over: object = {}) => r.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", ...over })
      const task = (chatId: string, taskChatId: string | null, title: string) => r.createTask({ chatId, taskChatId, agentId: lead.id, byAgentId: lead.id, title })
      const origin = yield* chat()
      const own = yield* chat({ taskOf: origin.id, parentId: origin.id })
      const inner = yield* chat({ taskOf: own.id, parentId: own.id })
      const parent = yield* task(origin.id, own.id, "Parent")
      const child = yield* task(own.id, inner.id, "Child")
      const mention = yield* task(own.id, null, "Handed by mention")
      const sibling = yield* task(origin.id, null, "Stays")
      const turn = { chatId: own.id, agentId: lead.id, model: "x/y", clientId: null, depth: 1, taskId: mention.id }
      const live = yield* r.enqueueTurn(turn)
      const over = yield* r.enqueueTurn(turn)
      yield* r.finishTurn(over.id, { state: "interrupted", error: null, messageId: null })
      yield* r.setResumeAt(own.id, 5)
      yield* r.addSuggestion({ ownerId: "ana", connector: "G", source: "g", kind: "meeting_soon", sourceKey: "k", title: "t", detail: "" })
      const [suggested] = yield* r.suggestionsOf("ana")
      yield* r.setSuggestion(suggested!.id, { state: "started", taskId: parent.id })

      const work = yield* r.removeTask(parent.id)
      expect(work.chats).toEqual([own.id, inner.id])
      expect(work.turns.map((t) => t.id)).toEqual([live.id]) // the finished one has nothing to stop
      expect((yield* r.tasks({ open: true, limit: 50 })).map((t) => t.id)).toEqual([sibling.id])
      expect(yield* r.task(child.id)).toBeUndefined()
      expect(yield* r.openTasks()).toEqual([]) // no chat waits for their reports
      expect(yield* r.dueResumes(10)).toEqual([]) // nor continues after a usage limit
      expect([(yield* r.turnRow(live.id))!.taskId, (yield* r.turnRow(over.id))!.taskId]).toEqual([null, null])
      expect(yield* r.suggestion(suggested!.id)).toMatchObject({ state: "started", taskId: null })
      expect((yield* r.chat(own.id))!.id).toBe(own.id) // the conversations stay
      expect(yield* r.removeTask("nope")).toEqual({ chats: [], turns: [] })
    })
  ))

// Spec 027, team servers: the chats a person doesn't see are left out in the query, before the limit, so a page is
// still full of what they see (not short, or empty, because the newest rows were someone else's).
test("tasks: hidden chats are left out before the limit", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const lead = yield* r.createAgent({ name: "Lead", instructions: "x", model: "x/y" })
      const p = yield* r.createProject({ name: "app", brief: "", path: null })
      const mine = yield* r.createChat({ projectId: p.id, agentIds: [lead.id], model: "x/y" })
      const theirs = yield* r.createChat({ projectId: p.id, agentIds: [lead.id], model: "x/y" })
      const older = yield* r.createTask({ chatId: mine.id, taskChatId: null, agentId: lead.id, byAgentId: null, title: "mine, older" })
      yield* r.createTask({ chatId: theirs.id, taskChatId: null, agentId: lead.id, byAgentId: null, title: "theirs, first" })
      yield* r.createTask({ chatId: theirs.id, taskChatId: null, agentId: lead.id, byAgentId: null, title: "theirs, newest" })
      expect((yield* r.tasks({ open: true, limit: 1, hidden: [theirs.id] })).map((x) => x.id)).toEqual([older.id])
      expect((yield* r.tasks({ open: true, limit: 1, hidden: [] })).length).toBe(1)
    })
  ))

// Spec 030 (D11): a suggestion is its owner's; the same item twice is kept once, and started or hidden ones leave the list.
test("suggestions: once per item, per owner; started and hidden leave the list", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const s = { connector: "Gmail", source: "gmail", kind: "mail", sourceKey: "m1", title: "Answer Ana", detail: "" }
      expect(yield* r.addSuggestion({ ownerId: "ana", ...s })).toBe(true)
      expect(yield* r.addSuggestion({ ownerId: "ana", ...s })).toBe(false)
      expect(yield* r.addSuggestion({ ownerId: "bia", ...s })).toBe(true)
      const [mine] = yield* r.suggestionsOf("ana")
      expect(mine!.title).toBe("Answer Ana")
      yield* r.setSuggestion(mine!.id, { state: "hidden" })
      expect(yield* r.suggestionsOf("ana")).toEqual([])
      expect(yield* r.addSuggestion({ ownerId: "ana", ...s })).toBe(false) // hidden stays hidden
      expect((yield* r.suggestionsOf("bia")).length).toBe(1)
    })
  ))

test("reads in SQL: a chat's last messages in order, one message by id, the open tasks a chat gave", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const c = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      const say = (text: string) => Effect.andThen(Effect.sleep("2 millis"), r.addMessage({ chatId: c.id, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 }))
      const [, , third] = [yield* say("one"), yield* say("two"), yield* say("three")]
      expect((yield* r.recentMessages(c.id, 2)).map((m) => m.text)).toEqual(["two", "three"])
      expect((yield* r.message(third.id))?.text).toBe("three")
      expect(yield* r.message("nope")).toBeUndefined()
      const t1 = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y", taskOf: c.id, taskBy: "a" })
      const other = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
      yield* r.createChat({ projectId: null, agentIds: [], model: "x/y", taskOf: other.id })
      expect((yield* r.openTasks({ chatId: c.id })).map((t) => t.id)).toEqual([t1.id])
      expect((yield* r.openTasks({ id: t1.id })).map((t) => t.taskOf)).toEqual([c.id])
      expect((yield* r.openTasks()).length).toBe(2)
    })
  ))

test("a forgotten fact is not learned again from what was said, in its own scope; other scopes learn it as usual", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      yield* r.addMemory({ scope: "user", text: "Likes green tea", state: "forgotten", origin: "manual", chatId: null })
      // Automatic learning (consolidation, an agent's note), in other words or as pending: refused.
      expect(yield* r.addMemory({ scope: "user", text: "likes green teas", state: "active", origin: "auto", chatId: null })).toBeUndefined()
      expect(yield* r.addMemory({ scope: "user", text: "Likes green tea", state: "pending", origin: "auto", chatId: null })).toBeUndefined()
      // Another scope has no such record: learned as usual.
      expect(yield* r.addMemory({ scope: "project:other", text: "Likes green tea", state: "active", origin: "auto", chatId: null })).toBeDefined()
    })
  ))

test("taught again by the person, a forgotten fact comes back as it was: one row, active", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const old = (yield* r.addMemory({ scope: "user", text: "Likes green tea", state: "forgotten", origin: "auto", chatId: null, reason: "too much" }))!
      const back = (yield* r.addMemory({ scope: "user", text: "likes green teas", state: "active", origin: "manual", chatId: null }))!
      expect(back.id).toBe(old.id)
      expect(back.state).toBe("active")
      expect(back.reason).toBeNull()
      const rows = (yield* r.memories()).filter((m) => m.scope === "user" && m.text.toLowerCase().includes("green tea"))
      expect(rows.map((m) => m.state)).toEqual(["active"])
    })
  ))

test("a correction to a fact the person forgot changes nothing: the active fact it would replace stays active", () =>
  run(":memory:", (r) =>
    Effect.gen(function* () {
      const sp = (yield* r.addMemory({ scope: "user", text: "Lives in Sao Paulo", state: "active", origin: "auto", chatId: null }))!
      yield* r.addMemory({ scope: "user", text: "Lives in Berlin", state: "forgotten", origin: "manual", chatId: null })
      expect(yield* r.keep({ scope: "user", kind: "fact", text: "Lives in Berlin", origin: "auto", chatId: null, replaces: sp.id })).toBeUndefined()
      expect((yield* r.memories()).find((m) => m.id === sp.id)?.state).toBe("active")
    })
  ))

test("approvals (spec 053): a card carries the asking agent's latest review as the server recorded it, and only that agent's", () =>
  run(join(mkdtempSync(join(tmpdir(), "zorel-review-card-")), "z.db"), (r) =>
    Effect.gen(function* () {
      const dev = yield* r.createAgent({ name: "Dev", instructions: "", model: "x/y" })
      const critic = yield* r.createAgent({ name: "Critic", instructions: "", model: "x/y" })
      const other = yield* r.createAgent({ name: "Other", instructions: "", model: "x/y" })
      const c = yield* r.createChat({ projectId: null, agentIds: [dev.id, critic.id, other.id], model: "x/y" })
      const rc = yield* r.createChat({ projectId: null, agentIds: [critic.id], model: "x/y" })
      const turn = yield* r.enqueueTurn({ chatId: c.id, agentId: dev.id, model: "x/y", clientId: null, depth: 0 })
      const card = { chatId: c.id, turnId: turn.id, stepId: null, agentId: dev.id, kind: "tool", tool: "x", summary: "s", args: "{}", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 } as const
      expect((yield* r.addApproval(card)).review).toBeUndefined() // no review yet
      const t = yield* r.createTask({ chatId: c.id, taskChatId: rc.id, agentId: critic.id, byAgentId: dev.id, title: "Review: x", kind: "review", round: 2, subjectHash: "h" })
      expect((yield* r.addApproval(card)).review).toMatchObject({ by: critic.id, verdict: null, round: 2 }) // asked, no verdict read: shown as none
      yield* r.setVerdict(rc.id, "changes_requested")
      expect((yield* r.addApproval(card)).review).toMatchObject({ by: critic.id, verdict: "changes_requested", round: 2 })
      expect((yield* r.addApproval({ ...card, agentId: other.id })).review).toBeUndefined() // another agent's work is not covered by it
      yield* r.setTaskClosed(t.id, "done")
      expect(yield* r.setVerdict(rc.id, "approved")).toBeUndefined() // a finished review keeps what was recorded
    })
  ))

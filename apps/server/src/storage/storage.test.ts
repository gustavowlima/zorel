// Cleaning never takes what is in use: hidden conversations, a chat made while it works, the newest backup.
import { BunServices } from "@effect/platform-bun"
import { expect, test } from "bun:test"
import { Effect, FileSystem, PlatformError } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Store } from "#server/db"
import { clean, measure } from "./storage"

const folder = (...files: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-storage-"))
  for (const f of files) {
    mkdirSync(join(dir, f, ".."), { recursive: true })
    writeFileSync(join(dir, f), "12345")
  }
  return dir
}
const run = <A>(work: Effect.Effect<A, never, BunServices.BunServices>) => Effect.runPromise(Effect.provide(work, BunServices.layer))
const nobody = { chatAccessAll: () => Effect.succeed([]), projects: () => Effect.succeed([]), routines: () => Effect.succeed([]) }

test("orphans: a conversation no list shows keeps its files; a deleted one's go, and are counted", async () => {
  const dir = folder("attachments/gone/a", "runs/gone/b", "runs/_ask/c", "workspaces/p0.git/HEAD", "workspaces/note.txt")
  await run(
    Effect.gen(function* () {
      const store = yield* Store
      const hidden = yield* store.createChat({ projectId: null, agentIds: [], model: "ollama/x", hidden: true })
      const project = yield* store.createProject({ name: "P", brief: "", path: null })
      const agent = yield* store.createAgent({ name: "A", instructions: "", model: "ollama/x" })
      const routine = yield* store.createRoutine({ agentId: agent.id, chatId: hidden.id, name: "R", prompt: "", cron: null, token: null, nextRunAt: null, watch: null })
      const kept = [join(dir, "attachments", hidden.id), join(dir, "workspaces", `${project.id}.git`), join(dir, "runs", routine.id)] // its steps' outputs
      for (const k of kept) mkdirSync(k, { recursive: true })
      const report = yield* measure(dir, { projects: [], chats: [], messages: new Map() }, store)
      expect(report.cleanup).toEqual([{ id: "backups", bytes: 0 }, { id: "orphans", bytes: 15 }])
      expect(yield* clean(dir, "orphans", store)).toEqual({ items: 3, bytes: 15 })
      expect(kept.every((k) => existsSync(k))).toBe(true)
    }).pipe(Effect.provide(Store.layer(":memory:")))
  )
  expect(existsSync(join(dir, "runs", "_ask", "c"))).toBe(true)
  expect(existsSync(join(dir, "workspaces", "note.txt"))).toBe(true)
  rmSync(dir, { recursive: true })
})

test("orphans: a chat made while the folders are listed is not one", async () => {
  const dir = folder("runs/gone/b")
  // It starts right after the server answered which chats there are.
  const asked = { ...nobody, chatAccessAll: () => Effect.sync(() => (mkdirSync(join(dir, "runs", "new")), [])) }
  expect((await run(clean(dir, "orphans", asked))).items).toBe(1)
  expect(readdirSync(join(dir, "runs"))).toEqual(["new"])
  rmSync(dir, { recursive: true })
})

test("one that can't be removed isn't counted, and the others still go", async () => {
  const dir = folder("runs/a/f", "runs/b/f")
  const stuck = Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    remove: (path: string, o?: object) =>
      path.endsWith("a") ? Effect.fail(PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method: "remove" })) : fs.remove(path, o)
  }))
  expect(await run(Effect.provideServiceEffect(clean(dir, "orphans", nobody), FileSystem.FileSystem, stuck))).toEqual({ items: 1, bytes: 5 })
  expect(readdirSync(join(dir, "runs"))).toEqual(["a"])
  rmSync(dir, { recursive: true })
})

test("backups: the newest stays", async () => {
  const dir = folder("backups/zero-2025-01-01.db", "backups/zorel-2026-01-01.db", "backups/zorel-2026-01-02.db", "backups/before-import-x/zorel.db")
  expect(await run(clean(dir, "backups", nobody))).toEqual({ items: 2, bytes: 10 })
  expect(readdirSync(join(dir, "backups")).sort()).toEqual(["before-import-x", "zorel-2026-01-02.db"])
  rmSync(dir, { recursive: true })
})

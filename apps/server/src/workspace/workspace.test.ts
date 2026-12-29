// Workspace checkpoints with a real git: what a turn changed, its diff, undo, and the folders Zorel refuses.
import { expect, test } from "bun:test"
import type { Project } from "@zorel/contracts"
import { Effect, Exit, Layer } from "effect"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { DataDir } from "#server/storage/data-dir"
import { Workspace } from "./workspace"

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-ws-"))
  const data = join(root, "data")
  const folder = join(root, "app")
  mkdirSync(join(folder, "src"), { recursive: true })
  mkdirSync(join(folder, "node_modules", "x"), { recursive: true })
  writeFileSync(join(folder, "src", "a.ts"), "export const a = 1\n")
  writeFileSync(join(folder, "keep.md"), "keep\n")
  writeFileSync(join(folder, "node_modules", "x", "i.js"), "ignored\n")
  const project: Project = { id: "p1", name: "app", brief: "", path: folder, agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0 }
  const run = <A, E>(f: Effect.Effect<A, E, Workspace>) => Effect.runPromise(f.pipe(Effect.provide(Workspace.layer.pipe(Layer.provide(DataDir.layer(data))))) as Effect.Effect<A>)
  const runExit = <A, E>(f: Effect.Effect<A, E, Workspace>) => Effect.runPromise(Effect.exit(f).pipe(Effect.provide(Workspace.layer.pipe(Layer.provide(DataDir.layer(data))))))
  return { root, data, folder, project, run, runExit }
}

test("a turn's changes, diff and undo come from checkpoints; the project's own files stay its own", async () => {
  const { root, folder, project, run } = setup()
  const before = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "a.ts"), "export const a = 2\nexport const b = 3\n")
  writeFileSync(join(folder, "src", "new.ts"), "new\n")
  rmSync(join(folder, "keep.md"))
  writeFileSync(join(folder, "node_modules", "x", "i.js"), "changed but ignored\n")
  const after = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!

  const changes = await run(Effect.flatMap(Workspace, (w) => w.changes(project.id, before, after)))
  expect(changes.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
    { path: "keep.md", added: 0, removed: 1, status: "deleted" },
    { path: "src/a.ts", added: 2, removed: 1, status: "modified" },
    { path: "src/new.ts", added: 1, removed: 0, status: "added" }
  ])
  const diff = await run(Effect.flatMap(Workspace, (w) => w.diff(project.id, before, after)))
  expect(diff.find((d) => d.path === "src/a.ts")!.patch).toContain("+export const b = 3")
  expect(existsSync(join(folder, ".git"))).toBe(false) // the shadow repository lives in Zorel's data folder

  const files = await run(Effect.flatMap(Workspace, (w) => w.files(project, before)))
  expect(files.find((f) => f.path === "src/new.ts")!.status).toBe("added")
  expect(files.some((f) => f.path.startsWith("node_modules"))).toBe(false)

  const undone = await run(Effect.flatMap(Workspace, (w) => w.restore(project, before, after)))
  expect(undone.conflicts).toEqual([])
  expect(readFileSync(join(folder, "src", "a.ts"), "utf8")).toBe("export const a = 1\n")
  expect(existsSync(join(folder, "src", "new.ts"))).toBe(false)
  expect(readFileSync(join(folder, "keep.md"), "utf8")).toBe("keep\n")
  rmSync(root, { recursive: true, force: true })
})

test("undo refuses when a file the turn touched changed afterwards", async () => {
  const { root, folder, project, run } = setup()
  const before = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "a.ts"), "turn\n")
  const after = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "a.ts"), "you edited it later\n")
  const r = await run(Effect.flatMap(Workspace, (w) => w.restore(project, before, after)))
  expect(r.conflicts).toEqual(["src/a.ts"])
  expect(readFileSync(join(folder, "src", "a.ts"), "utf8")).toBe("you edited it later\n")
  rmSync(root, { recursive: true, force: true })
})

test("undo takes a file's name as it is: one that reads as a pattern never writes over another", async () => {
  const { root, folder, project, run } = setup()
  writeFileSync(join(folder, "src", "[id].ts"), "page\n")
  writeFileSync(join(folder, "src", "i.ts"), "index\n")
  const before = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "[id].ts"), "turn\n")
  const after = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "i.ts"), "you edited it later\n")
  expect((await run(Effect.flatMap(Workspace, (w) => w.restore(project, before, after)))).conflicts).toEqual([])
  expect(readFileSync(join(folder, "src", "[id].ts"), "utf8")).toBe("page\n")
  expect(readFileSync(join(folder, "src", "i.ts"), "utf8")).toBe("you edited it later\n")
  rmSync(root, { recursive: true, force: true })
})

test("undo is all or nothing: a file that can't be written puts the others back as they were", async () => {
  if (process.platform === "win32" || process.getuid?.() === 0) return // a read-only folder stops neither
  const { root, folder, project, run } = setup()
  mkdirSync(join(folder, "zz"))
  writeFileSync(join(folder, "zz", "last.ts"), "1\n")
  const before = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  writeFileSync(join(folder, "src", "a.ts"), "turn\n")
  writeFileSync(join(folder, "src", "new.ts"), "new\n")
  rmSync(join(folder, "zz", "last.ts"))
  rmSync(join(folder, "keep.md"))
  const after = (await run(Effect.flatMap(Workspace, (w) => w.snapshot(project))))!
  chmodSync(join(folder, "zz"), 0o500)
  const exit = await run(Effect.exit(Effect.flatMap(Workspace, (w) => w.restore(project, before, after))))
  chmodSync(join(folder, "zz"), 0o700)
  expect(Exit.isFailure(exit)).toBe(true)
  expect(readFileSync(join(folder, "src", "a.ts"), "utf8")).toBe("turn\n")
  expect(readFileSync(join(folder, "src", "new.ts"), "utf8")).toBe("new\n")
  expect(existsSync(join(folder, "keep.md"))).toBe(false)
  // So it can be asked again.
  expect((await run(Effect.flatMap(Workspace, (w) => w.restore(project, before, after)))).conflicts).toEqual([])
  expect(readFileSync(join(folder, "zz", "last.ts"), "utf8")).toBe("1\n")
  expect(existsSync(join(folder, "src", "new.ts"))).toBe(false)
  rmSync(root, { recursive: true, force: true })
})

test("a git killed in the middle doesn't stop the checkpoints: its lock goes, and a repository half made is finished", async () => {
  const { root, data, folder, project, run } = setup()
  const snapshot = () => run(Effect.flatMap(Workspace, (w) => w.snapshot(project)))
  const shadow = join(data, "workspaces", "p1.git")
  // Killed right after `git init`, before Zorel's own excludes.
  mkdirSync(shadow, { recursive: true })
  Bun.spawnSync(["git", "init", "-q", "--template="], { cwd: folder, env: { ...process.env, GIT_DIR: shadow, GIT_WORK_TREE: folder } })
  const tree = await snapshot()
  expect(tree).not.toBeNull()
  expect((await run(Effect.flatMap(Workspace, (w) => w.files(project, null)))).some((f) => f.path.startsWith("node_modules"))).toBe(false)
  writeFileSync(join(shadow, "index.lock"), "")
  writeFileSync(join(folder, "keep.md"), "changed\n")
  const next = await snapshot()
  expect(next).not.toBeNull()
  expect(next).not.toBe(tree)
  rmSync(root, { recursive: true, force: true })
})

test("folders Zorel refuses: relative, missing, a file, the disk root, home and its own data folder", async () => {
  const { root, data, folder, runExit, run } = setup()
  mkdirSync(data, { recursive: true })
  const reason = async (p: string) => {
    const exit = await runExit(Effect.flatMap(Workspace, (w) => w.validate(p)))
    return Exit.isFailure(exit) ? JSON.stringify(exit.cause).match(/"reason":"(\w+)"/)?.[1] : "ok"
  }
  expect(await reason("app")).toBe("relative")
  expect(await reason(join(root, "nope"))).toBe("missing")
  expect(await reason(join(folder, "keep.md"))).toBe("not_directory")
  expect(await reason("/")).toBe("forbidden")
  expect(await reason(homedir())).toBe("forbidden")
  expect(await reason(join(data))).toBe("forbidden")
  expect(await run(Effect.flatMap(Workspace, (w) => w.validate(folder)))).toContain("app")
  rmSync(root, { recursive: true, force: true })
})

test("a copy starts with the folder's files and joins back next to later changes; a clash is marked in the copy only", async () => {
  const { root, folder, project, run } = setup()
  const copy = join(root, "copy")
  mkdirSync(copy)
  writeFileSync(join(copy, "old.md"), "from the last commit\n")
  const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
  const join_ = (base: string) => run(Effect.flatMap(Workspace, (w) => w.joinCopy(project, copy, base)))

  const base = await run(Effect.flatMap(Workspace, (w) => w.fillCopy(project, copy)))
  expect(read(copy, "src/a.ts")).toBe("export const a = 1\n")
  expect(existsSync(join(copy, "old.md"))).toBe(false)
  expect(existsSync(join(copy, "node_modules"))).toBe(false)
  expect(await join_(base)).toEqual({ changes: [] })

  writeFileSync(join(folder, "mine.md"), "mine\n")
  writeFileSync(join(copy, "[id].tsx"), "page\n")
  rmSync(join(copy, "keep.md"))
  const joined = await join_(base)
  expect("changes" in joined && joined.changes.map((c) => [c.path, c.status]).sort()).toEqual([["[id].tsx", "added"], ["keep.md", "deleted"]])
  expect([read(folder, "mine.md"), read(folder, "[id].tsx"), existsSync(join(folder, "keep.md"))]).toEqual(["mine\n", "page\n", false])

  writeFileSync(join(folder, "src", "a.ts"), "export const a = 2\n")
  writeFileSync(join(copy, "src", "a.ts"), "export const a = 3\n")
  const clash = await join_(base)
  if (!("conflicts" in clash)) throw new Error("expected a clash")
  expect(clash.conflicts).toEqual(["src/a.ts"])
  expect(read(folder, "src/a.ts")).toBe("export const a = 2\n")
  expect(read(copy, "src/a.ts")).toBe("<<<<<<< project\nexport const a = 2\n=======\nexport const a = 3\n>>>>>>> copy\n")
  expect(await join_(clash.base)).toEqual({ marks: ["src/a.ts"] })
  writeFileSync(join(copy, "src", "a.ts"), "export const a = 23\n")
  expect("changes" in (await join_(clash.base))).toBe(true)
  expect(read(folder, "src/a.ts")).toBe("export const a = 23\n")
})

test("a file the project's git follows although it is ignored is in the checkpoints, and joins from a copy", async () => {
  const { root, folder, project, run } = setup()
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: folder, stdio: "pipe" })
  mkdirSync(join(folder, "dist"))
  writeFileSync(join(folder, ".gitignore"), "dist/\nnode_modules/\n")
  for (const f of ["x.js", "gone.js", "[id].js"]) writeFileSync(join(folder, "dist", f), "old\n")
  git("init", "-q")
  git("add", "-A")
  git("add", "-f", "dist")
  git("commit", "-qm", "first")
  writeFileSync(join(folder, "dist", "i.js"), "only here\n") // ignored and not followed: never in a checkpoint
  const copy = join(root, "copy")
  git("worktree", "add", "-q", "-b", "part", copy)

  const base = await run(Effect.flatMap(Workspace, (w) => w.fillCopy(project, copy)))
  for (const f of ["x.js", "[id].js"]) writeFileSync(join(copy, "dist", f), "new\n")
  rmSync(join(copy, "dist", "gone.js"))
  const joined = await run(Effect.flatMap(Workspace, (w) => w.joinCopy(project, copy, base)))
  expect("changes" in joined && joined.changes.map((c) => [c.path, c.status]).sort()).toEqual([["dist/[id].js", "modified"], ["dist/gone.js", "deleted"], ["dist/x.js", "modified"]])
  expect(["x.js", "[id].js", "i.js"].map((f) => readFileSync(join(folder, "dist", f), "utf8"))).toEqual(["new\n", "new\n", "only here\n"])
  expect(existsSync(join(folder, "dist", "gone.js"))).toBe(false)
  rmSync(root, { recursive: true, force: true })
})

test("hundreds of files join at once", async () => {
  const { root, folder, project, run } = setup()
  const copy = join(root, "copy")
  mkdirSync(copy)
  const base = await run(Effect.flatMap(Workspace, (w) => w.fillCopy(project, copy)))
  for (let i = 0; i < 600; i++) writeFileSync(join(copy, `f${i}.txt`), `${i}`)
  const joined = await run(Effect.flatMap(Workspace, (w) => w.joinCopy(project, copy, base)))
  expect("changes" in joined && joined.changes.length).toBe(600)
  expect(readFileSync(join(folder, "f599.txt"), "utf8")).toBe("599")
  rmSync(root, { recursive: true, force: true })
})

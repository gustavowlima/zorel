import { BunServices } from "@effect/platform-bun"
import { describe, expect, test } from "bun:test"
import { Effect, Fiber, FileSystem, PlatformError } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cloneRepo, cloneTarget, gitClone, isInternal, repoName, repoProblem, targetProblem } from "./clone"

// What a clone gives, or why it failed, as a value.
const run = <E>(work: Effect.Effect<{ path: string }, E & { readonly message: string }, BunServices.BunServices>) =>
  Effect.runPromise(work.pipe(Effect.catch((e) => Effect.succeed({ error: (e as { message: string }).message })), Effect.provide(BunServices.layer)))
const keep = (path: string) => Effect.succeed({ path })
// A transport that says it began and then never answers.
const hang = (began: string) => `ext::sh -c touch% ${began};sleep% 60`
const started = async (began: string) => {
  for (let i = 0; i < 400 && !existsSync(began); i++) await Bun.sleep(25)
  expect(existsSync(began)).toBe(true)
}

const repository = () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-clone-"))
  const src = join(root, "src")
  mkdirSync(src)
  const git = (args: string[], cwd = src) => Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
  git(["init", "-q"])
  writeFileSync(join(src, "README.md"), "hi")
  git(["add", "."])
  git(["commit", "-qm", "first"])
  return { root, url: `file://${src}`, git }
}

describe("cloning a project's repository", () => {
  test("what an address may be, here and on a team server", () => {
    expect(repoProblem("https://github.com/me/zorel.git", true)).toBeNull()
    expect(repoProblem("https://gitlab.example.com/team/app", true)).toBeNull()
    expect(repoProblem("git@github.com:me/zorel.git", false)).toBeNull()
    expect(repoProblem("ssh://git@github.com/me/zorel.git", false)).toBeNull()
    expect(repoProblem("git@github.com:me/zorel.git", true)).toContain("https")
    expect(repoProblem("file:///etc", false)).not.toBeNull()
    expect(repoProblem("ext::sh -c touch% /tmp/x", false)).not.toBeNull()
    expect(repoProblem("/srv/repos/app", false)).not.toBeNull()
    expect(repoProblem("http://github.com/me/zorel", false)).not.toBeNull()
    expect(repoProblem("https://me:token@github.com/me/zorel", false)).toContain("password")
  })
  test("internal addresses are refused on a server", () => {
    for (const ip of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "172.20.1.1", "192.168.1.10", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isInternal(ip)).toBe(true)
    for (const ip of ["140.82.112.3", "8.8.8.8", "2606:4700::1111", "172.32.0.1"]) expect(isInternal(ip)).toBe(false)
  })
  test("the folder: named after the repository unless one is given, new or empty, never home or data", () => {
    const home = mkdtempSync(join(tmpdir(), "zorel-clone-home-"))
    expect(repoName("https://github.com/me/My App.git")).toBe("my-app")
    expect(repoName("git@github.com:me/zorel.git")).toBe("zorel")
    expect(cloneTarget(null, "https://github.com/me/zorel.git", home)).toBe(join(home, "zorel"))
    expect(cloneTarget("~/work/x", "https://github.com/me/zorel", home)).toBe(join(home, "work/x"))
    mkdirSync(join(home, "zorel"))
    expect(cloneTarget(null, "https://github.com/me/zorel.git", home)).toBe(join(home, "zorel")) // empty: still free
    writeFileSync(join(home, "zorel", "a"), "")
    expect(cloneTarget("", "https://github.com/me/zorel.git", home)).toBe(join(home, "zorel-2"))
    expect(cloneTarget("~/zorel", "https://github.com/me/zorel.git", home)).toBe(join(home, "zorel")) // asked for: said, not moved
    const data = join(home, "data")
    mkdirSync(data)
    expect(targetProblem(join(home, "new"), data, home)).toBeNull()
    expect(targetProblem(home, data, home)).not.toBeNull()
    expect(targetProblem(join(data, "x"), data, home)).not.toBeNull()
    expect(targetProblem(join(home, "missing", "x"), data, home)).toContain("doesn't exist")
    mkdirSync(join(home, "full"))
    writeFileSync(join(home, "full", "a"), "")
    expect(targetProblem(join(home, "full"), data, home)).toContain("isn't empty")
  })
  test("a clone lands in the folder; a failed one leaves nothing", async () => {
    const { root, url, git } = repository()
    const dataDir = join(root, "data")
    // file:// only because the test allows it; the app never does (cloneRepo refuses it before git runs).
    const ok = await run(gitClone(url, join(root, "dest"), "file", keep))
    expect(ok).toEqual({ path: expect.stringContaining("dest") })
    expect(readdirSync(join(root, "dest")).sort()).toEqual([".git", "README.md"])
    expect(git(["status", "--porcelain"], join(root, "dest")).stdout.toString()).toBe("")
    expect(await run(cloneRepo(url, join(root, "dest2"), { server: false, dataDir }, keep))).toEqual({ error: expect.any(String) })
    const refused = await run(gitClone(url, join(root, "dest2"), "https:ssh", keep)) // git itself refuses it too
    expect("error" in refused).toBe(true)
    expect(existsSync(join(root, "dest2"))).toBe(false)
    mkdirSync(join(root, "empty"))
    const failed = await run(cloneRepo("https://127.0.0.1:1/none.git", join(root, "empty"), { server: false, dataDir }, keep))
    expect("error" in failed).toBe(true)
    expect(readdirSync(join(root, "empty"))).toEqual([])
  })
  test("one that is left or cut short blocks nothing, and what the person put there meanwhile stays", async () => {
    const { root, url } = repository()
    const dest = join(root, "left")
    const fiber = Effect.runFork(gitClone(hang(join(root, "began")), dest, "ext", keep).pipe(Effect.provide(BunServices.layer)))
    await started(join(root, "began"))
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(existsSync(dest)).toBe(false)
    // Into a folder that was already there, with a file added while it ran.
    mkdirSync(join(root, "mine"))
    const other = Effect.runFork(gitClone(hang(join(root, "began2")), join(root, "mine"), "ext", keep).pipe(Effect.provide(BunServices.layer)))
    await started(join(root, "began2"))
    writeFileSync(join(root, "mine", "notes.txt"), "mine")
    await Effect.runPromise(Fiber.interrupt(other))
    expect(readdirSync(join(root, "mine"))).toEqual(["notes.txt"])
    // Zorel killed while cloning: the next try takes the folder all the same, and clears what was left.
    mkdirSync(join(dest, ".zorel-clone-dead", ".git"), { recursive: true })
    expect(targetProblem(dest, join(root, "data"))).toBeNull()
    expect(await run(gitClone(url, dest, "file", keep))).toEqual({ path: expect.stringContaining("left") })
    expect(readdirSync(dest).sort()).toEqual([".git", "README.md"])
  })
  test("a second clone into the same folder is refused and doesn't touch the first", async () => {
    const { root, url } = repository()
    const dest = join(root, "twice")
    const first = Effect.runFork(gitClone(hang(join(root, "began")), dest, "ext", keep).pipe(Effect.provide(BunServices.layer)))
    await started(join(root, "began"))
    expect(await run(gitClone(url, dest, "file", keep))).toEqual({ error: expect.stringContaining("already being cloned") })
    expect(readdirSync(dest)).toHaveLength(1)
    await Effect.runPromise(Fiber.interrupt(first))
    expect(existsSync(dest)).toBe(false)
  })
  test("kept only with its project: one that can't be made, or a move that fails, leaves the disk as it was", async () => {
    const { root, url } = repository()
    const dest = join(root, "kept")
    const failed = await run(gitClone(url, dest, "file", (path) => Effect.suspend(() => Effect.fail({ message: existsSync(join(path, "README.md")) ? "no project" : "not there yet" }))))
    expect(failed).toEqual({ error: "no project" })
    expect(existsSync(dest)).toBe(false)
    const stuck = Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      rename: (a: string, b: string) => (b === join(a, "..", "..", "README.md") ? Effect.fail(PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method: "rename" })) : fs.rename(a, b))
    }))
    expect("error" in (await run(Effect.provideServiceEffect(gitClone(url, dest, "file", keep), FileSystem.FileSystem, stuck)))).toBe(true)
    expect(existsSync(dest)).toBe(false)
    // Leaving once it is being kept waits for it: the project and its folder, both.
    let made = false
    const keeping = Promise.withResolvers<void>()
    const slow = (path: string) => Effect.sync(keeping.resolve).pipe(Effect.andThen(Effect.sleep("100 millis")), Effect.andThen(Effect.sync(() => { made = true })), Effect.as({ path }))
    const fiber = Effect.runFork(gitClone(url, dest, "file", slow).pipe(Effect.provide(BunServices.layer)))
    await keeping.promise
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(made).toBe(true)
    expect(readFileSync(join(dest, "README.md"), "utf8")).toBe("hi")
  })
})

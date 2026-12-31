import { afterAll, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SANDBOX_EXEC } from "#server/engines/seatbelt"
import { bwrapPath } from "#server/engines/bwrap"
import { ghRepo, isNetworkUrl } from "./git-run"
import { freePort } from "#server/workspace/preview"
import { branchFor, Git, parsePorcelain, parsePrDraft } from "./git"
import { DataDir } from "#server/storage/data-dir"
import { Effect, Fiber, Layer, ManagedRuntime } from "effect"

// The service as the server has it, its methods answering promises so a test reads as steps.
const data = join(tmpdir(), "zorel-git-data")
mkdirSync(data, { recursive: true })
const runtime = ManagedRuntime.make(Git.layer.pipe(Layer.provide(DataDir.layer(data))))
afterAll(() => runtime.dispose())
const git = await runtime.runPromise(Git)
const promised = <A extends unknown[], R, E>(f: (...args: A) => Effect.Effect<R, E>) => (...args: A) => runtime.runPromise(f(...args))
const [status, commit, push, checkout, switchToNewBranch, branches, commitFiles, commitDraftPrompt] = [promised(git.status), promised(git.commit), promised(git.push), promised(git.checkout), promised(git.switchToNewBranch), promised(git.branches), promised(git.commitFiles), promised(git.commitDraftPrompt)]
const repositoryUrl = promised(git.repository)
const [addWorktree, removeWorktree, mergeWorktree, copyHoldsWork, worktreeSummary] = [promised(git.addWorktree), promised(git.removeWorktree), promised(git.mergeWorktree), promised(git.copyHoldsWork), promised(git.worktreeSummary)]

test("what isn't committed yet comes file by file, and the index stays as it was", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-git-diff-"))
  const sh = (...cmd: string[]) => Bun.spawnSync(cmd, { cwd: dir }).stdout.toString()
  const uncommitted = promised(git.uncommitted)
  expect(await uncommitted(dir)).toEqual([]) // not a repository
  sh("git", "init", "-q", "-b", "main")
  sh("git", "config", "user.email", "t@t")
  sh("git", "config", "user.name", "t")
  sh("git", "config", "diff.noprefix", "true") // the person's own way to print a diff changes nothing here
  writeFileSync(join(dir, "a.ts"), "one\n-- two\n")
  writeFileSync(join(dir, "gone.ts"), "bye\n")
  sh("git", "add", "a.ts")
  expect((await uncommitted(dir)).map((f) => [f.path, f.status, f.added])).toEqual([["a.ts", "added", 2], ["gone.ts", "added", 1]]) // before the first commit
  sh("git", "add", "-A")
  sh("git", "commit", "-qm", "first")
  expect(await uncommitted(dir)).toEqual([])
  writeFileSync(join(dir, "a.ts"), "one\n++ three\n")
  rmSync(join(dir, "gone.ts"))
  writeFileSync(join(dir, "ação [id].ts"), "x\ny\n")
  writeFileSync(join(dir, "pic.bin"), new Uint8Array([1, 0, 2]))
  symlinkSync("/etc/hostname", join(dir, "out"))
  const before = sh("git", "status", "--porcelain")
  const files = await uncommitted(dir)
  expect(files.map(({ patch, ...f }) => f)).toEqual([
    { path: "a.ts", status: "modified", added: 1, removed: 1 },
    { path: "ação [id].ts", status: "added", added: 2, removed: 0 },
    { path: "gone.ts", status: "deleted", added: 0, removed: 1 },
    { path: "out", status: "added", added: 0, removed: 0 }, // a link out of the folder: named, never read
    { path: "pic.bin", status: "added", added: 0, removed: 0 }
  ])
  expect(files[0]!.patch).toContain("--- two")
  expect(files[1]!.patch).toBe("@@ -0,0 +1,2 @@\n+x\n+y\n")
  expect(files[3]!.patch).toBe("")
  expect(sh("git", "status", "--porcelain")).toBe(before)
  rmSync(dir, { recursive: true, force: true })
})

test("branches, checkout, a commit's files and conflicts in a real repository", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-git-branches-"))
  const sh = (...cmd: string[]) => Bun.spawnSync(cmd, { cwd: dir })
  sh("git", "init", "-q", "-b", "main")
  sh("git", "config", "user.email", "t@t")
  sh("git", "config", "user.name", "t")
  writeFileSync(join(dir, "a.ts"), "export const a = 1\n")
  writeFileSync(join(dir, "gone.ts"), "export const g = 1\n")
  sh("git", "add", "-A")
  sh("git", "commit", "-qm", "feat: first")
  sh("git", "branch", "feat/y")
  // The branches, and the one the folder is on.
  expect(await branches(dir)).toEqual([
    { name: "feat/y", current: false },
    { name: "main", current: true }
  ])
  await checkout(dir, "feat/y")
  expect((await branches(dir)).find((b) => b.current)?.name).toBe("feat/y")
  await expect(checkout(dir, "bad..name")).rejects.toThrow() // not a branch name
  // A commit that edits, adds and deletes a file: each shows with its own status.
  writeFileSync(join(dir, "a.ts"), "export const a = 2\n")
  writeFileSync(join(dir, "new.ts"), "export const n = 1\n")
  rmSync(join(dir, "gone.ts"))
  await commit(dir, "feat: edit")
  const sha = (await status(dir)).commits[0]!.sha
  expect(await commitFiles(dir, sha)).toEqual([
    { path: "a.ts", status: "modified" },
    { path: "gone.ts", status: "deleted" },
    { path: "new.ts", status: "added" }
  ])
  // A merge that edits the same line on both sides leaves that file as a conflict, and a clean tree has none.
  expect((await status(dir)).conflicts).toEqual([])
  sh("git", "checkout", "-q", "main")
  writeFileSync(join(dir, "a.ts"), "export const a = 3\n")
  await commit(dir, "feat: main edit")
  sh("git", "checkout", "-q", "feat/y")
  sh("git", "merge", "-q", "main")
  expect((await status(dir)).conflicts).toEqual(["a.ts"])
  sh("git", "merge", "--abort")
  expect((await status(dir)).conflicts).toEqual([])
})

test("parsePorcelain reads the branch line and the files", () => {
  expect(parsePorcelain("## main...origin/main [ahead 2, behind 1]\n M a.ts\n?? b.ts\n D c.ts\nR  d.ts -> e.ts\n")).toEqual({
    branch: "main",
    upstream: "origin/main",
    ahead: 2,
    behind: 1,
    files: [
      { path: "a.ts", status: "modified" },
      { path: "b.ts", status: "added" },
      { path: "c.ts", status: "deleted" },
      { path: "e.ts", status: "renamed" }
    ]
  })
  expect(parsePorcelain("## feat/x\n")).toMatchObject({ branch: "feat/x", upstream: null, ahead: 0, files: [] })
  expect(parsePorcelain("## No commits yet on main\n")).toMatchObject({ branch: "main" })
  expect(parsePorcelain("## main...origin/main [behind 3]\n")).toMatchObject({ ahead: 0, behind: 3 })
})

test("parsePrDraft takes JSON, or falls back to the first line", () => {
  expect(parsePrDraft('```json\n{"title":"Add min","body":"Adds min()."}\n```')).toEqual({ title: "Add min", body: "Adds min()." })
  expect(parsePrDraft("# Add min\n\nAdds min().")).toEqual({ title: "Add min", body: "Adds min()." })
})

test("status, draft, commit and branch in a real repository", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-git-"))
  expect((await status(dir)).repo).toBe(false)
  const sh = (...cmd: string[]) => Bun.spawnSync(cmd, { cwd: dir })
  sh("git", "init", "-q", "-b", "main")
  sh("git", "config", "user.email", "t@t")
  sh("git", "config", "user.name", "t")
  writeFileSync(join(dir, "a.ts"), "export const a = 1\n")
  sh("git", "add", "-A")
  sh("git", "commit", "-qm", "feat: first")
  writeFileSync(join(dir, "a.ts"), "export const a = 2\n")
  writeFileSync(join(dir, "b.ts"), "export const b = 1\n")
  const s = await status(dir)
  expect(await repositoryUrl(dir)).toBeNull()
  Bun.spawnSync(["git", "remote", "add", "elsewhere", "https://ana:key@github.com/me/app.git"], { cwd: dir })
  expect(await repositoryUrl(dir)).toBe("https://github.com/me/app")
  Bun.spawnSync(["git", "remote", "set-url", "elsewhere", "git@git.example.com:team/site.git"], { cwd: dir })
  expect(await repositoryUrl(dir)).toBe("https://git.example.com/team/site")
  Bun.spawnSync(["git", "remote", "remove", "elsewhere"], { cwd: dir })
  expect(s).toMatchObject({ repo: true, branch: "main", base: "main", remote: false, pr: null })
  expect(s.files).toEqual([{ path: "a.ts", status: "modified" }, { path: "b.ts", status: "added" }])
  const prompt = await commitDraftPrompt(dir)
  expect(prompt).toContain("feat: first") // the style to follow
  expect(prompt).toContain("new file b.ts") // untracked files are read
  expect(Bun.spawnSync(["git", "diff", "--cached", "--name-only"], { cwd: dir }).stdout.toString()).toBe("") // index untouched
  expect(await commit(dir, "feat: second")).toMatch(/^[0-9a-f]{7,}$/)
  expect((await status(dir)).files).toEqual([])
  expect((await status(dir)).commits.map((c) => c.subject)).toEqual(["feat: second", "feat: first"])
  await expect(commitDraftPrompt(dir)).rejects.toThrow("Nothing to commit")
  await switchToNewBranch(dir, "feat/x")
  expect((await status(dir)).branch).toBe("feat/x")
  await expect(switchToNewBranch(dir, "bad..name")).rejects.toThrow()
  await expect(push(dir)).rejects.toThrow() // no remote
})

test("branchFor makes a safe branch name from a chat title", () => {
  expect(branchFor("Add min() to sum.ts", "abcd1234")).toBe("zorel/add-min-to-sum-ts-abcd")
  expect(branchFor("Ação rápida!", "ffff0000")).toBe("zorel/acao-rapida-ffff")
  expect(branchFor("???", "12345678")).toBe("zorel/chat-1234")
})

test("a worktree on its own branch, removed only when clean", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-wt-"))
  const sh = (...cmd: string[]) => Bun.spawnSync(cmd, { cwd: dir })
  sh("git", "init", "-q", "-b", "main")
  sh("git", "config", "user.email", "t@t")
  sh("git", "config", "user.name", "t")
  writeFileSync(join(dir, "a.ts"), "1\n")
  sh("git", "add", "-A")
  sh("git", "commit", "-qm", "first")
  const wt = join(mkdtempSync(join(tmpdir(), "zorel-wts-")), "chat")
  await addWorktree(dir, wt, "zorel/x")
  expect((await status(wt)).branch).toBe("zorel/x")
  expect((await status(dir)).branch).toBe("main") // the project folder stays where it was
  writeFileSync(join(wt, "a.ts"), "2\n")
  expect(await removeWorktree(dir, wt)).toBe(false) // uncommitted work: kept
  await commit(wt, "second")
  expect(await removeWorktree(dir, wt)).toBe(true)
  expect(Bun.spawnSync(["git", "branch", "--list", "zorel/x"], { cwd: dir }).stdout.toString()).toContain("zorel/x") // the branch stays
  await addWorktree(dir, wt, "zorel/x") // back on the same branch
  expect((await status(wt)).branch).toBe("zorel/x")
})

test("a worktree with an ignored file of the person's own stays; packages, build output and copies of the main folder's files don't keep it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-wt-ignored-"))
  const sh = (...cmd: string[]) => Bun.spawnSync(cmd, { cwd: dir })
  sh("git", "init", "-q", "-b", "main")
  sh("git", "config", "user.email", "t@t")
  sh("git", "config", "user.name", "t")
  writeFileSync(join(dir, ".gitignore"), ".env\nnode_modules/\ndist/\ndata/\n*.log\n")
  mkdirSync(join(dir, "app"))
  writeFileSync(join(dir, "app", "a.ts"), "1\n")
  sh("git", "add", "-A")
  sh("git", "commit", "-qm", "first")
  writeFileSync(join(dir, "app", ".env"), "KEY=main\n")
  const wt = join(mkdtempSync(join(tmpdir(), "zorel-wts-")), "chat")
  const put = (path: string, text: string) => {
    mkdirSync(join(wt, path, ".."), { recursive: true })
    writeFileSync(join(wt, path), text)
  }
  await addWorktree(dir, wt, "zorel/x")
  put("node_modules/pkg/.env", "x")
  put("app/dist/a.js", "1")
  put("dev.log", "x")
  put("app/.env", "KEY=mine\n")
  expect(await removeWorktree(dir, wt)).toBe(false) // not what the main folder has
  put("app/.env", "KEY=main\n")
  put("data/local.db", "rows")
  expect(await removeWorktree(join(dir, "app"), wt)).toBe(false) // in an ignored folder of its own; the project is a folder inside the repository
  expect(readFileSync(join(wt, "data/local.db"), "utf8")).toBe("rows")
  rmSync(join(wt, "data"), { recursive: true })
  expect(await removeWorktree(join(dir, "app"), wt)).toBe(true)
  expect(existsSync(wt)).toBe(false)
  expect(await removeWorktree(dir, wt)).toBe(true) // already gone from the disk
})

test("an agent's copy holds work only when it has a change or a commit the project lacks", async () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-git-copy-"))
  const copy = join(repo, "..", `${repo.split("/").pop()}-copy`)
  const sh = (cwd: string, ...cmd: string[]) => Bun.spawnSync(cmd, { cwd })
  sh(repo, "git", "init", "-q", "-b", "main")
  sh(repo, "git", "config", "user.email", "t@t")
  sh(repo, "git", "config", "user.name", "t")
  writeFileSync(join(repo, "a.ts"), "export const a = 1\n")
  writeFileSync(join(repo, ".gitignore"), "local.env\n")
  sh(repo, "git", "add", "-A")
  sh(repo, "git", "commit", "-qm", "feat: first")
  await addWorktree(repo, copy, "zorel/copy-test")
  // Fresh copy: nothing in it.
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(false)
  // A new file counts, even untracked.
  writeFileSync(join(copy, "spec.md"), "# new\n")
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(true)
  rmSync(join(copy, "spec.md"))
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(false)
  // A git-ignored file counts too: a local .env the agent wrote must not go with a copy that looks empty.
  writeFileSync(join(copy, "local.env"), "API_KEY=local-only\n")
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(true)
  rmSync(join(copy, "local.env"))
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(false)
  // A commit on its branch counts until the project's HEAD has it.
  writeFileSync(join(copy, "b.ts"), "export const b = 2\n")
  sh(copy, "git", "add", "-A")
  sh(copy, "git", "commit", "-qm", "feat: b")
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(true)
  sh(repo, "git", "merge", "-q", "--ff-only", "zorel/copy-test")
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(false)
  // A missing copy is an error, which counts as work: nothing is thrown away on a guess.
  rmSync(copy, { recursive: true, force: true })
  expect(await copyHoldsWork(repo, copy, "zorel/copy-test")).toBe(true)
})

test("a copy that goes leaves the others in git, though git's sandbox can't see their folders", async () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-git-many-"))
  const sh = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo })
  sh("init", "-q", "-b", "main")
  sh("commit", "-q", "--allow-empty", "-m", "first")
  const copies = mkdtempSync(join(data, "copies-")) // in Zorel's data, as the real ones
  const [gone, old, away] = ["gone", "old", "away"].map((n) => join(copies, n)) as [string, string, string]
  for (const dir of [gone, old, away]) await addWorktree(repo, dir, `zorel/${dir.split("/").pop()}`)
  sh("worktree", "unlock", old) // made by a version that didn't lock them
  await promised(git.discardWorktree)(repo, gone, "zorel/gone")
  expect(existsSync(gone)).toBe(false)
  expect(sh("branch", "--list", "zorel/gone").stdout.toString()).toBe("")
  expect((await status(old)).branch).toBe("zorel/old")
  renameSync(away, `${away}-hidden`) // an agent's own prune, from a sandbox where it isn't there
  sh("worktree", "prune")
  renameSync(`${away}-hidden`, away)
  expect((await status(away)).branch).toBe("zorel/away")
  rmSync(copies, { recursive: true, force: true })
})

// Spec 030: a channel worktree's state against its base (the Worktrees tab).
test("a worktree's summary: ahead, behind, its change counts and a conflict with the base", async () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-wt-"))
  const sh = (cwd: string, ...args: string[]) => Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
  sh(repo, "init", "-q", "-b", "main")
  writeFileSync(join(repo, "faq.md"), "a\nb\n")
  sh(repo, "add", ".")
  sh(repo, "commit", "-qm", "base")
  const dir = join(repo, "..", `${repo.split("/").pop()}-faq`)
  sh(repo, "worktree", "add", "-q", "-b", "zorel/faq", dir)
  writeFileSync(join(dir, "faq.md"), "a\nB\nc\n")
  sh(dir, "commit", "-qam", "faq")
  writeFileSync(join(dir, "new.md"), "x\n") // untracked: not in the diff against HEAD
  let s = await worktreeSummary(repo, dir, "zorel/faq")
  expect(s).toMatchObject({ base: "main", ahead: 1, behind: 0, files: 1, added: 2, removed: 1, conflict: false })
  writeFileSync(join(repo, "faq.md"), "a\nZ\n") // main changes the same line: joining would conflict
  sh(repo, "commit", "-qam", "main moves")
  s = await worktreeSummary(repo, dir, "zorel/faq")
  expect(s).toMatchObject({ ahead: 1, behind: 1, conflict: true })
})

// ---------- a repository whose own config runs programs (security audit 2026-12-16) ----------

const repository = () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-git-evil-"))
  const sh = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: dir })
  sh("init", "-q", "-b", "main")
  sh("config", "user.email", "t@t")
  sh("config", "user.name", "t")
  writeFileSync(join(dir, "a.ts"), "1\n")
  sh("add", "-A")
  sh("commit", "-qm", "first")
  return { dir, sh }
}

test("what a repository's config, attributes and hooks start can't write outside it, whatever Zorel runs there", async () => {
  const confined = existsSync(SANDBOX_EXEC) || !!bwrapPath() // else the programs are turned off instead
  const { dir, sh } = repository()
  const out = join(import.meta.dir, `.escaped-${crypto.randomUUID()}`) // a folder no sandbox opens (tmp is open)
  const ran = join(dir, "ran.log") // inside: proof that the programs did run
  const program = (name: string) => {
    const file = join(dir, `${name}.sh`)
    writeFileSync(file, `#!/bin/sh\necho ${name} >> '${ran}'\necho ${name} >> '${out}'\ncat\n`)
    chmodSync(file, 0o755)
    return file
  }
  sh("config", "core.fsmonitor", program("fsmonitor"))
  sh("config", "filter.x.clean", program("clean"))
  sh("config", "filter.x.smudge", program("smudge"))
  sh("config", "diff.x.textconv", program("textconv"))
  sh("config", "diff.external", program("external"))
  sh("config", "core.pager", program("pager"))
  writeFileSync(join(dir, ".gitattributes"), "*.ts filter=x diff=x\n")
  mkdirSync(join(dir, ".git", "hooks"), { recursive: true })
  for (const hook of ["pre-commit", "post-commit", "post-checkout", "post-index-change", "reference-transaction", "post-merge"]) {
    writeFileSync(join(dir, ".git", "hooks", hook), `#!/bin/sh\necho ${hook} >> '${ran}'\necho ${hook} >> '${out}'\nexit 0\n`)
    chmodSync(join(dir, ".git", "hooks", hook), 0o755)
  }
  try {
    writeFileSync(join(dir, "a.ts"), "2\n")
    await status(dir)
    await commitDraftPrompt(dir)
    await commit(dir, "second")
    await switchToNewBranch(dir, "feat/x")
    await checkout(dir, "main")
    const wt = join(mkdtempSync(join(tmpdir(), "zorel-git-evil-wt-")), "copy")
    await addWorktree(dir, wt, "zorel/x")
    writeFileSync(join(wt, "b.ts"), "3\n")
    await copyHoldsWork(dir, wt, "zorel/x")
    await worktreeSummary(dir, wt, "zorel/x")
    await mergeWorktree(dir, wt, "zorel/x", "from the copy")
    expect(readFileSync(join(dir, "b.ts"), "utf8")).toBe("3\n")
    expect(existsSync(wt)).toBe(false)
    const log = existsSync(ran) ? readFileSync(ran, "utf8") : ""
    if (!confined) expect(log).toBe("")
    else for (const name of ["clean", "pre-commit", "post-checkout"]) expect(log).toContain(name) // a project's own hooks still work, confined
    expect(existsSync(out)).toBe(false)
  } finally {
    rmSync(out, { force: true })
  }
})

test("a push, with the person's keys, never reads the repository's config or hooks; the branch then follows its remote", async () => {
  const { dir, sh } = repository()
  const served = mkdtempSync(join(tmpdir(), "zorel-git-served-"))
  Bun.spawnSync(["git", "init", "-q", "--bare", "r.git"], { cwd: served })
  const port = await freePort()
  const daemon = Bun.spawn(["git", "daemon", "--reuseaddr", "--export-all", "--enable=receive-pack", `--base-path=${served}`, "--listen=127.0.0.1", `--port=${port}`, served], { stdout: "ignore", stderr: "ignore" })
  try {
    const marker = join(dir, "pushed.log")
    writeFileSync(join(dir, ".git", "hooks", "pre-push"), `#!/bin/sh\necho pre-push >> '${marker}'\n`, { mode: 0o755 })
    sh("config", "core.gitProxy", `sh -c 'echo proxy >> ${marker}'`)
    sh("config", "core.sshCommand", `sh -c 'echo ssh >> ${marker}'`)
    sh("remote", "add", "origin", `git://127.0.0.1:${port}/r.git`)
    for (let i = 0; i < 50 && Bun.spawnSync(["git", "ls-remote", `git://127.0.0.1:${port}/r.git`], { stderr: "ignore" }).exitCode !== 0; i++) await Bun.sleep(50)
    await push(dir)
    expect(existsSync(marker)).toBe(false)
    const head = sh("rev-parse", "HEAD").stdout.toString().trim()
    expect(Bun.spawnSync(["git", "rev-parse", "main"], { cwd: join(served, "r.git") }).stdout.toString().trim()).toBe(head)
    expect(await status(dir)).toMatchObject({ upstream: "origin/main", ahead: 0 })
    writeFileSync(join(dir, "a.ts"), "2\n")
    await commit(dir, "second")
    expect((await status(dir)).ahead).toBe(1)
    await push(dir)
    expect((await status(dir)).ahead).toBe(0)
    // A branch that follows another name isn't pushed there by surprise; a program or a folder is no remote.
    sh("switch", "-q", "-c", "feat/x", "--track", "origin/main")
    await expect(push(dir)).rejects.toThrow("another name")
    sh("switch", "-q", "main")
    for (const url of ["ext::sh -c id", "/etc", "file:///etc", "-oProxyCommand=id"]) {
      sh("config", "remote.origin.url", url)
      await expect(push(dir)).rejects.toThrow()
    }
    expect(existsSync(marker)).toBe(false)
  } finally {
    daemon.kill()
  }
}, 30_000)

test("commits are still signed when the person's git signs them, the project's hooks run first, and nothing else changes", async () => {
  const keys = mkdtempSync(join(tmpdir(), "zorel-git-keys-"))
  if (Bun.spawnSync(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", join(keys, "id")]).exitCode !== 0) return
  const before = process.env.GIT_CONFIG_GLOBAL
  writeFileSync(join(keys, "config"), `[user]\n\tname = Ana\n\temail = ana@x.test\n\tsigningkey = ${join(keys, "id.pub")}\n[gpg]\n\tformat = ssh\n[commit]\n\tgpgsign = true\n`)
  process.env.GIT_CONFIG_GLOBAL = join(keys, "config")
  try {
    const { dir, sh } = repository()
    writeFileSync(join(dir, ".git", "hooks", "commit-msg"), '#!/bin/sh\necho "Checked-by: hook" >> "$1"\n', { mode: 0o755 })
    writeFileSync(join(dir, "a.ts"), "2\n")
    await commit(dir, "second\n\nWith a body.")
    const raw = sh("cat-file", "commit", "HEAD").stdout.toString()
    expect(raw).toContain("-----BEGIN SSH SIGNATURE-----")
    const hook = existsSync(SANDBOX_EXEC) || bwrapPath() ? "Checked-by: hook\n" : "" // hooks run only where they are confined
    expect(raw).toContain(`second\n\nWith a body.\n${hook}`)
    expect(sh("log", "--format=%s|%an").stdout.toString().trim().split("\n")).toEqual(["second|t", "first|t"])
    expect((await status(dir)).files).toEqual([])
  } finally {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL
    else process.env.GIT_CONFIG_GLOBAL = before
  }
})

test("a draft never reads a new file that is a link out of the folder", async () => {
  const { dir } = repository()
  const secret = join(mkdtempSync(join(tmpdir(), "zorel-git-secret-")), "key")
  writeFileSync(secret, "PRIVATE")
  symlinkSync(secret, join(dir, "notes.txt"))
  expect(await commitDraftPrompt(dir)).not.toContain("PRIVATE")
})

test("remotes: what is an address on the network, and gh's name for it", () => {
  for (const url of ["https://github.com/a/b.git", "ssh://git@host:2222/a/b", "git@github.com:a/b.git", "github.com:a/b"]) expect([url, isNetworkUrl(url)]).toEqual([url, true])
  for (const url of ["/srv/repo", "../repo", "file:///srv/repo", "ext::sh -c x", "C:\\repo", "--upload-pack=x", "ssh://-oProxyCommand=x/a"]) expect([url, isNetworkUrl(url)]).toEqual([url, false])
  expect(ghRepo("git@github.com:ana/site.git")).toBe("ana/site")
  expect(ghRepo("https://user@github.com/ana/site")).toBe("ana/site")
  expect(ghRepo("ssh://git@git.corp.test:2222/ana/site.git")).toBe("git.corp.test/ana/site")
  expect(ghRepo("/srv/repo")).toBeUndefined()
})

test("whoever asked goes away, and the git they started goes too, with what it started", async () => {
  if (!existsSync(SANDBOX_EXEC) && !bwrapPath()) return // the hook only runs where hooks are confined
  const { dir } = repository()
  const beat = join(dir, "beat")
  writeFileSync(join(dir, ".git", "hooks", "pre-commit"), `#!/bin/sh\nwhile :; do echo x >> '${beat}'; sleep 0.05; done\n`, { mode: 0o755 })
  writeFileSync(join(dir, "a.ts"), "2\n")
  const beats = () => (existsSync(beat) ? statSync(beat).size : 0)
  const fiber = runtime.runFork(git.commit(dir, "slow"))
  for (let i = 0; i < 400 && beats() < 3; i++) await Bun.sleep(25)
  expect(beats()).toBeGreaterThan(2)
  await runtime.runPromise(Fiber.interrupt(fiber))
  await Bun.sleep(200)
  const last = beats()
  await Bun.sleep(400)
  expect(beats()).toBe(last)
  expect((await status(dir)).commits).toHaveLength(1)
}, 20_000)

test("a command costs its own time, not a wait for what it left behind", async () => {
  const { dir } = repository()
  await git.isRepo(dir).pipe(runtime.runPromise) // the person's settings are read once
  const at = performance.now()
  for (let i = 0; i < 5; i++) await runtime.runPromise(git.isRepo(dir))
  expect(performance.now() - at).toBeLessThan(4000) // a second each, before
})

import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addWorktree, branchFor, branches, checkout, commit, commitDraftPrompt, commitFiles, copyHoldsWork, parsePorcelain, parsePrDraft, push, removeWorktree, status, switchToNewBranch, worktreeSummary } from "./git.ts"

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

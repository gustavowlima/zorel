// Git from the chat (the project's own repository, in the folder the chat's agents work in): where the branch is,
// what changed, and the three steps that ship it — commit, push, open a pull request (GitHub, through the `gh`
// CLI when it is installed and signed in). Messages are written by the person or drafted by the chat's model from
// the diff, in the style of the repository's recent commits. Nothing here runs without the person pressing it.
// How git itself is run, and why never plainly: git-run.ts.
import { BunServices } from "@effect/platform-bun"
import { type FileDiff, GitFailed, type GitStatus } from "@zorel/contracts"
import { Context, Effect, FileSystem, Layer } from "effect"
import { existsSync, rmdirSync } from "node:fs"
import { lstat, readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { which } from "#server/cli/index"
import type { Ran } from "#server/lib/command"
import { readText } from "#server/workspace/fs-ops"
import { ghRepo, isNetworkUrl, makeGitRun } from "./git-run"
import { firstOf } from "#server/lib/text"

const MAX_DIFF = 40_000 // diff text handed to the model for a draft, and shown of one file
const MAX_NEW_FILES = 200 // new files read for the panel's diff
const OUT_CAP = 2_000 // git's message kept for an error
const NO_REPO: GitStatus = { repo: false, branch: null, base: null, upstream: null, ahead: 0, behind: 0, files: [], remote: false, gh: false, pr: null, commits: [], conflicts: [] }

// What signs git and gh in when the server has no login of its own (github.ts).
type SignedIn = Record<string, string>

const failed = (message: string) => new GitFailed({ message })
// What a command printed, or its own words as the failure.
const said = (program: string) => ({ out, err, code }: Ran) =>
  code === 0 ? Effect.succeed(out) : Effect.fail(failed((err.trim() || out.trim() || `${program} exited with ${code}`).slice(0, OUT_CAP)))

// "## main...origin/main [ahead 2, behind 1]" and one " M file" line per change.
export function parsePorcelain(out: string) {
  const [head = "", ...rest] = out.split("\n")
  const m = /^## (?:No commits yet on )?([^.\s]+)(?:\.\.\.(\S+))?(?: \[(?:ahead (\d+))?(?:, )?(?:behind (\d+))?\])?/.exec(head)
  return {
    branch: m?.[1] && m[1] !== "HEAD" ? m[1] : null,
    upstream: m?.[2] ?? null,
    ahead: Number(m?.[3] ?? 0),
    behind: Number(m?.[4] ?? 0),
    files: rest.filter((l) => l.trim()).map(fileOf)
  }
}

// One " M file" line: "??" and A are new, D gone, R renamed ("old -> new": the new name), the rest modified.
const fileOf = (line: string) => {
  const xy = line.slice(0, 2)
  const path = line.slice(3)
  const status = xy === "??" || xy.includes("A") ? "added" : xy.includes("D") ? "deleted" : xy.includes("R") ? "renamed" : "modified"
  return { path: status === "renamed" ? path.slice(path.indexOf(" -> ") + 4) : path, status } as const
}

// `git log --format=%h%x1f%s%x1f%ct`: the first `ahead` are not on the upstream yet.
const parseLog = (out: string, ahead: number) =>
  out
    .split("\n")
    .filter(Boolean)
    .map((line, i) => {
      const [sha = "", subject = "", at = "0"] = line.split("\x1f")
      return { sha, subject, at: Number(at) * 1000, pushed: i >= ahead }
    })

// The model's answer to a PR draft (tolerates a fence or text around the JSON).
export function parsePrDraft(text: string): { title: string; body: string } {
  try {
    const v = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { title?: unknown; body?: unknown }
    if (typeof v.title === "string" && v.title.trim()) return { title: v.title.trim().slice(0, 200), body: typeof v.body === "string" ? v.body.trim() : "" }
  } catch {}
  const [title = "", ...rest] = text.trim().split("\n")
  return { title: title.replace(/^#+\s*/, "").slice(0, 200), body: rest.join("\n").trim() }
}

export const cleanMessage = (text: string) => text.trim().replace(/^```\w*\n?|\n?```$/g, "").trim()

// A branch name from a chat title: "Add min() to sum.ts" → "zorel/add-min-to-sum-ts".
export const branchFor = (title: string, id: string) =>
  `zorel/${
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "") // accents off: "ação" → "acao"
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "chat"
  }-${id.slice(0, 4)}`

// "3 files changed, 12 insertions(+), 3 deletions(-)": the counts, zero when a part is missing.
function parseShortstat(out: string): { files: number; added: number; removed: number } {
  const n = (re: RegExp) => Number(re.exec(out)?.[1] ?? 0)
  return { files: n(/(\d+) files? changed/), added: n(/(\d+) insertions?\(\+\)/), removed: n(/(\d+) deletions?\(-\)/) }
}

const clip = (s: string) => (s.length > MAX_DIFF ? `${firstOf(s, MAX_DIFF)}\n[… diff cut at ${MAX_DIFF} characters]` : s)
const linesOf = (out: string) => out.split("\n").filter(Boolean)

// A new file's start, read as the Files panel reads it: a link that leaves the folder gives nothing.
const untrackedText = (cwd: string, path: string) => Effect.orElseSucceed(Effect.try(() => (readText(cwd, path).contents ?? "").slice(0, 4000)), () => "")

// One file of `git diff`: its status from the header, its counts from the lines; no hunk means binary (or only its mode).
function fileDiff(chunk: string): FileDiff[] {
  const path = /^diff --git a\/(.+?) b\/(.+)$/m.exec(chunk)?.[2]
  if (!path) return []
  const at = chunk.search(/^@@ /m)
  const lines = at < 0 ? [] : chunk.slice(at).split("\n")
  const head = at < 0 ? chunk : chunk.slice(0, at)
  return [{
    path,
    status: /^new file mode/m.test(head) ? "added" : /^deleted file mode/m.test(head) ? "deleted" : "modified",
    added: lines.filter((l) => l.startsWith("+")).length,
    removed: lines.filter((l) => l.startsWith("-")).length,
    patch: at < 0 ? "" : clip(chunk)
  }]
}

// A file git doesn't follow yet, read as the Files panel reads it: all its lines are new. A link that leaves the folder,
// a binary or a very large file comes with no lines.
const newFile = (cwd: string, path: string) =>
  Effect.map(Effect.orElseSucceed(Effect.try(() => readText(cwd, path).contents ?? ""), () => ""), (text): FileDiff => {
    const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n")
    return { path, status: "added", added: lines.length, removed: 0, patch: lines.length ? clip(`@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join("\n")}\n`) : "" }
  })

// The folder, when it is empty: never what someone left in it (rmdir refuses that).
const dropEmpty = (dir: string) => Effect.ignore(Effect.try(() => rmdirSync(dir)))

// Git-ignored names a command makes again: installed packages, build output, caches and logs.
const REBUILT = /^(node_modules|vendor|Pods|\.?venv|\.yarn|\.pnpm-store|dist|build|out|target|coverage|__pycache__|\.(next|nuxt|output|svelte-kit|turbo|cache|parcel-cache|vite|expo|gradle|dart_tool|terraform|tox|pytest_cache|mypy_cache|ruff_cache|eslintcache|DS_Store)|.+\.(log|pyc|tsbuildinfo|egg-info))$/
const MAX_COMPARED = 20 * 1024 * 1024

/**
 * Whether one of these git-ignored paths of a worktree is the person's own: a file no command makes again (a .env, a local
 * database), unless the main folder has it just the same. A folder counts by the files in it; the first own one ends it.
 */
async function holdsOwn(main: string, dir: string, paths: ReadonlyArray<string>): Promise<boolean> {
  for (const path of paths) {
    if (path.split("/").some((name) => REBUILT.test(name))) continue
    const file = await lstat(join(dir, path))
    if (file.isDirectory()) {
      if (await holdsOwn(main, dir, (await readdir(join(dir, path))).map((name) => join(path, name)))) return true
    } else if (file.isFile()) {
      const there = await lstat(join(main, path)).catch(() => undefined)
      // shortcut: a file over 20 MB is not compared and keeps the worktree, compare in chunks if copied databases pile up.
      if (!there?.isFile() || there.size !== file.size || file.size > MAX_COMPARED) return true
      const [a, b] = await Promise.all([readFile(join(dir, path)), readFile(join(main, path))])
      if (!a.equals(b)) return true
    }
  }
  return false
}

const makeGit = Effect.gen(function* () {
  const { local, clean } = yield* makeGitRun
  const fs = yield* FileSystem.FileSystem
  const gh = which("gh") // the GitHub CLI, if installed (looked up once)

  // git in the sandbox (the repository's config and hooks are the agents' to write), and the same when a failure only
  // means there is nothing to say.
  const git = (cwd: string, args: ReadonlyArray<string>, also: ReadonlyArray<string> = []) => Effect.flatMap(local(cwd, args, { also }), said("git"))
  const quiet = (cwd: string, args: ReadonlyArray<string>, also: ReadonlyArray<string> = []) => Effect.orElseSucceed(git(cwd, args, also), () => "")
  const word = (cwd: string, args: ReadonlyArray<string>) => Effect.map(quiet(cwd, args), (out) => out.trim())

  // The default branch: origin's HEAD when known, else main or master if one exists.
  const baseBranch = Effect.fnUntraced(function* (cwd: string) {
    const head = yield* word(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
    if (head) return head.replace(/^origin\//, "")
    for (const b of ["main", "master"]) if (yield* word(cwd, ["rev-parse", "--verify", "--quiet", b])) return b
    return null
  })

  /** Whether `dir` is inside a git work tree. */
  const isRepo = (dir: string) => Effect.map(word(dir, ["rev-parse", "--is-inside-work-tree"]), (yes) => yes === "true")

  /** Whether `dir` is a repository's top folder: a worktree of it then has the same files in the same places. */
  const isRoot = (dir: string) => Effect.map(word(dir, ["rev-parse", "--is-inside-work-tree", "--show-prefix"]), (said) => said === "true")

  // Where a branch's pull request lives: the "upstream" remote when there is one (origin is then a fork of it), else
  // origin, or the only remote. Told to gh by name, so gh never reads the repository.
  const prPlace = Effect.fnUntraced(function* (cwd: string, branch: string) {
    const names = linesOf(yield* quiet(cwd, ["remote"]))
    const at = (name: string | undefined) => (name ? Effect.map(word(cwd, ["remote", "get-url", "--", name]), ghRepo) : Effect.succeed(undefined))
    const mine = yield* at(names.includes("origin") ? "origin" : names[0])
    const theirs = names.includes("upstream") ? yield* at("upstream") : undefined
    if (!mine) return undefined
    return theirs && theirs !== mine ? { repo: theirs, head: `${mine.split("/").at(-2)}:${branch}` } : { repo: mine, head: branch }
  })

  /** The address its pushes go to: origin's, or the only remote's; null without one. */
  const origin = Effect.fn("git.origin")(function* (cwd: string) {
    const names = linesOf(yield* quiet(cwd, ["remote"]))
    const name = names.includes("origin") ? "origin" : names[0]
    return (name && (yield* word(cwd, ["remote", "get-url", "--push", "--", name]))) || null
  })

  /** The web address of the repository the folder follows; null without one. */
  const repository = Effect.fn("git.repository")(function* (cwd: string) {
    if (!(yield* isRepo(cwd))) return null
    const repo = (yield* prPlace(cwd, ""))?.repo
    return repo ? `https://${repo.split("/").length === 2 ? `github.com/${repo}` : repo}` : null
  })

  // The branch's pull request; null without one, or when gh isn't signed in.
  const prOf = Effect.fnUntraced(function* (cwd: string, branch: string, env: SignedIn) {
    const place = gh ? yield* prPlace(cwd, branch) : undefined
    if (!gh || !place) return null
    const { out } = yield* clean(cwd, (run) => run(gh, ["pr", "view", place.head, "--repo", place.repo, "--json", "number,url,state,title"], env))
    const pr = JSON.parse(out) as { number: number; url: string; state: string; title: string }
    return { number: pr.number, url: pr.url, state: pr.state.toLowerCase(), title: pr.title }
  }, Effect.catchCause(() => Effect.succeed(null)))

  const status = Effect.fn("git.status")(function* (cwd: string, env: SignedIn = {}) {
    if (!(yield* isRepo(cwd))) return NO_REPO
    const now = parsePorcelain(yield* git(cwd, ["status", "--porcelain=v1", "-b", "--untracked-files=all"]))
    const remote = (yield* word(cwd, ["remote"])) !== ""
    const { pr, conflicts, base, log } = yield* Effect.all(
      {
        pr: remote && now.branch ? prOf(cwd, now.branch, env) : Effect.succeed(null),
        conflicts: Effect.map(quiet(cwd, ["diff", "--name-only", "--diff-filter=U"]), linesOf),
        base: baseBranch(cwd),
        log: quiet(cwd, ["log", "-15", "--format=%h%x1f%s%x1f%ct"])
      },
      { concurrency: "unbounded" }
    )
    return { repo: true, ...now, base, remote, gh: !!gh, pr, commits: parseLog(log, now.ahead), conflicts } satisfies GitStatus
  })

  /** What isn't committed yet in the folder, file by file (nothing is staged: the index is left as it is). */
  const uncommitted = Effect.fn("git.uncommitted")(function* (cwd: string) {
    if (!(yield* isRepo(cwd))) return []
    // Before the first commit there is no HEAD: what is staged then counts against nothing.
    const base = (yield* word(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"])) ? ["HEAD"] : ["--cached"]
    const [patch, untracked] = yield* Effect.all(
      [
        git(cwd, ["-c", "core.quotepath=false", "diff", "--relative", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", ...base]),
        git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"])
      ],
      { concurrency: "unbounded" }
    )
    const added = yield* Effect.forEach(untracked.split("\0").filter(Boolean).slice(0, MAX_NEW_FILES), (path) => newFile(cwd, path))
    return [...patch.split(/^(?=diff --git )/m).flatMap(fileDiff), ...added].sort((a, b) => (a.path < b.path ? -1 : 1))
  })

  // ---------- commit, push, pull request ----------

  // HEAD again, signed with the person's key, outside the sandbox and with nothing of the repository read.
  const sign = Effect.fnUntraced(function* (cwd: string) {
    const show = (format: string) => Effect.map(git(cwd, ["show", "-s", `--format=${format}`, "HEAD"]), (out) => out.replace(/\n$/, ""))
    const [old, tree, parents, message, who, key] = yield* Effect.all([show("%H"), show("%T"), show("%P"), show("%B"), show("%an%x00%ae%x00%ad%x00%cn%x00%ce%x00%cd"), word(cwd, ["config", "--get", "user.signingkey"])])
    const [an = "", ae = "", ad = "", cn = "", ce = "", cd = ""] = who.split("\0")
    const env = { GIT_AUTHOR_NAME: an, GIT_AUTHOR_EMAIL: ae, GIT_AUTHOR_DATE: ad, GIT_COMMITTER_NAME: cn, GIT_COMMITTER_EMAIL: ce, GIT_COMMITTER_DATE: cd }
    const parentArgs = parents.split(" ").filter(Boolean).flatMap((p) => ["-p", p])
    const signed = yield* clean(cwd, (run) =>
      run("git", [...(key && !key.startsWith("-") ? ["-c", `user.signingkey=${key}`] : []), "commit-tree", "-S", ...parentArgs, "-m", message, tree], env).pipe(
        Effect.flatMap(said("git")),
        Effect.flatMap((made) => Effect.flatMap(run("git", ["cat-file", "commit", made.trim()]), said("git")))
      )
    )
    const id = yield* Effect.flatMap(local(cwd, ["hash-object", "-t", "commit", "-w", "--stdin"], { stdin: signed }), said("git"))
    yield* git(cwd, ["update-ref", "HEAD", id.trim(), old])
  })

  // A command that makes a commit. Its hooks run in the sandbox, where the person's signing keys aren't: when their git
  // signs commits, the commit is made unsigned there and signed after.
  const committing = Effect.fnUntraced(function* (cwd: string, args: ReadonlyArray<string>) {
    const signs = (yield* word(cwd, ["config", "--type=bool", "--get", "commit.gpgsign"])) === "true"
    yield* git(cwd, signs ? ["-c", "commit.gpgsign=false", ...args] : args)
    if (signs) yield* sign(cwd)
  })

  /** Everything in the folder goes into the commit (what the panel shows is what gets committed). */
  const commit = Effect.fn("git.commit")(function* (cwd: string, message: string) {
    yield* git(cwd, ["add", "-A"])
    yield* committing(cwd, ["commit", "-m", message])
    return (yield* git(cwd, ["rev-parse", "--short", "HEAD"])).trim()
  })

  /**
   * To the branch's upstream, or a new one of the same name on origin. The push itself carries the person's keys, so it
   * runs outside the sandbox and away from the repository (`clean`): its hooks don't run.
   */
  const push = Effect.fn("git.push")(function* (cwd: string, env: SignedIn = {}) {
    const { branch, upstream } = yield* status(cwd)
    if (!branch) return yield* failed("Not on a branch.")
    const setting = (key: string) => (upstream ? word(cwd, ["config", "--get", `branch.${branch}.${key}`]) : Effect.succeed(""))
    const remote = (yield* setting("remote")) || "origin"
    const target = (yield* setting("merge")) || `refs/heads/${branch}`
    if (target !== `refs/heads/${branch}`) return yield* failed(`This branch follows ${upstream}, which has another name: push it from a terminal to say where it goes.`)
    const url = (yield* git(cwd, ["remote", "get-url", "--push", "--", remote])).trim()
    if (!isNetworkUrl(url)) return yield* failed("This remote isn't an address on the network: push it from a terminal.")
    const sha = (yield* git(cwd, ["rev-parse", "HEAD"])).trim()
    yield* clean(cwd, (run) => Effect.flatMap(run("git", ["push", "--", url, `${sha}:${target}`], env), said("git")))
    yield* git(cwd, ["update-ref", `refs/remotes/${remote}/${branch}`, sha])
    if (!upstream) yield* quiet(cwd, ["branch", `--set-upstream-to=${remote}/${branch}`])
    return branch
  })

  const createPr = Effect.fn("git.createPr")(function* (cwd: string, title: string, body: string, env: SignedIn = {}) {
    if (!gh) return yield* failed("The GitHub CLI (gh) is not installed.")
    const place = yield* prPlace(cwd, yield* push(cwd, env))
    if (!place) return yield* failed("This remote isn't a repository gh can open a pull request in.")
    const out = yield* clean(cwd, (run) => Effect.flatMap(run(gh, ["pr", "create", "--repo", place.repo, "--head", place.head, "--title", title, "--body", body], env), said("gh")))
    return out.trim().split("\n").at(-1) ?? ""
  })

  // ---------- branches ----------

  const aBranchName = (cwd: string, name: string) => git(cwd, ["check-ref-format", "--branch", name])

  /** A new branch from where the folder is now (the changes come along). */
  const switchToNewBranch = Effect.fn("git.switchToNewBranch")(function* (cwd: string, name: string) {
    yield* aBranchName(cwd, name)
    yield* git(cwd, ["switch", "-c", name])
  })

  /** The folder moves to an existing branch; git refuses when the uncommitted changes would be lost. */
  const checkout = Effect.fn("git.checkout")(function* (cwd: string, name: string) {
    yield* aBranchName(cwd, name)
    yield* git(cwd, ["switch", name])
  })

  /** The local branches, and which one the folder is on. */
  const branches = (cwd: string) =>
    Effect.map(git(cwd, ["for-each-ref", "--format=%(HEAD)%09%(refname:short)", "refs/heads"]), (out) =>
      linesOf(out).map((line) => {
        const [head = "", name = ""] = line.split("\t")
        return { name, current: head === "*" }
      })
    )

  /** The files one commit changed (`--name-status` lines: "M\tpath", or "R100\told\tnew" for a rename). */
  const commitFiles = (cwd: string, sha: string) =>
    Effect.map(git(cwd, ["show", "--name-status", "--format=", sha]), (out) =>
      linesOf(out).map((line) => {
        const [code = "", from = "", to] = line.split("\t")
        if (code.startsWith("R")) return { path: to ?? from, status: "renamed" as const }
        return { path: from, status: code === "A" ? ("added" as const) : code === "D" ? ("deleted" as const) : ("modified" as const) }
      })
    )

  // ---------- drafts: what the model reads to write a message ----------

  const commitDraftPrompt = Effect.fn("git.commitDraftPrompt")(function* (cwd: string) {
    // The diff against the last commit, plus new files (read, not staged: the index is left as it is).
    const [tracked, untracked, log] = yield* Effect.all(
      [quiet(cwd, ["diff", "HEAD"]), quiet(cwd, ["ls-files", "--others", "--exclude-standard"]), quiet(cwd, ["log", "-12", "--format=%B%n---"])],
      { concurrency: "unbounded" }
    )
    const added = yield* Effect.forEach(linesOf(untracked).slice(0, 50), (f) => Effect.map(untrackedText(cwd, f), (text) => `new file ${f}\n${text}`))
    const diff = [tracked, ...added].join("\n")
    if (!diff.trim()) return yield* failed("Nothing to commit.")
    return [
      "Write the commit message for this diff, in the style of the repository's recent commits below (language, length, prefixes, trailers).",
      "Answer with the message only: a subject line, then a blank line and a short body if it helps. No code fences.",
      `Recent commits:\n${log.trim() || "(none)"}`,
      `Diff:\n${clip(diff)}`
    ].join("\n\n")
  })

  const prDraftPrompt = Effect.fn("git.prDraftPrompt")(function* (cwd: string) {
    const base = `origin/${(yield* baseBranch(cwd)) ?? "main"}`
    const [log, stat] = yield* Effect.all([quiet(cwd, ["log", `${base}..HEAD`, "--format=%B%n---"]), quiet(cwd, ["diff", `${base}...HEAD`, "--stat"])], { concurrency: "unbounded" })
    if (!log.trim()) return yield* failed(`No commits ahead of ${base}.`)
    return [
      "Write the pull request for these commits.",
      'Answer with JSON only: {"title": "…", "body": "…"}. The body is short markdown: what changed and why, then how it was tested if the commits say.',
      `Commits:\n${clip(log)}`,
      `Files:\n${stat}`
    ].join("\n\n")
  })

  // ---------- worktrees: a chat on its own branch, in its own folder ----------

  /**
   * A worktree of the repository at `repo`: on that branch when it exists (a chat coming back to its branch), else on a
   * new branch from the current HEAD. Locked, as it may be out of sight: in the sandbox of another chat's agent, or of
   * git itself, its folder isn't there, and a `worktree prune` would forget it.
   */
  const addWorktree = Effect.fn("git.addWorktree")(function* (repo: string, dir: string, branch: string) {
    yield* aBranchName(repo, branch)
    const exists = yield* word(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.mapError((e) => failed(e.message))) // the sandbox opens a folder that is there; git takes an empty one
    yield* git(repo, ["worktree", "add", "--lock", ...(exists ? [dir, branch] : ["-b", branch, dir])], [dir]).pipe(Effect.onError(() => dropEmpty(dir)))
  })

  const takeWorktree = Effect.fnUntraced(function* (repo: string, dir: string, force: boolean) {
    yield* quiet(repo, ["worktree", "unlock", dir], [dir])
    yield* quiet(repo, ["worktree", "remove", ...(force ? ["--force"] : []), dir], [dir])
    yield* dropEmpty(dir) // in bubblewrap git empties it and can't remove the folder itself
    if (yield* fs.exists(dir).pipe(Effect.orElseSucceed(() => true))) yield* quiet(repo, ["worktree", "prune"]) // git couldn't remove it
  })

  /**
   * Removes the worktree when nothing in it is uncommitted (the branch and its commits stay). False, and it stays, when
   * it has changes or an ignored file of the person's own (holdsOwn), or git can't say: no work is lost.
   */
  const removeWorktree = Effect.fn("git.removeWorktree")(function* (repo: string, dir: string) {
    if (existsSync(dir)) {
      const left = (yield* git(dir, ["status", "--porcelain", "--ignored", "-z"])).split("\0").filter(Boolean)
      if (left.some((entry) => !entry.startsWith("!! "))) return false
      const main = (yield* word(repo, ["rev-parse", "--show-toplevel"])) || repo // the project may be a folder inside it
      if (yield* Effect.promise(() => holdsOwn(main, dir, left.map((entry) => entry.slice(3))).catch(() => true))) return false
    }
    yield* takeWorktree(repo, dir, false)
    return true
  })

  /**
   * An agent's own worktree (spec 016) back into the folder it came from: what it left uncommitted is committed on its
   * branch first, then the branch is merged with a merge commit. A conflict (or leaving halfway) aborts the merge, so
   * the folder stays as it was. After a merge the worktree and its branch go.
   */
  const mergeWorktree = Effect.fn("git.mergeWorktree")(function* (into: string, dir: string, branch: string, message: string) {
    if (yield* word(dir, ["status", "--porcelain"])) {
      yield* git(dir, ["add", "-A"])
      yield* committing(dir, ["commit", "-m", message])
    }
    yield* committing(into, ["merge", "--no-ff", "--no-edit", branch]).pipe(Effect.onError(() => quiet(into, ["merge", "--abort"])))
    yield* takeWorktree(into, dir, true)
    yield* quiet(into, ["branch", "-d", branch])
  })

  /** An agent's own worktree thrown away, with its branch. */
  const discardWorktree = Effect.fn("git.discardWorktree")(function* (repo: string, dir: string, branch: string) {
    yield* takeWorktree(repo, dir, true)
    yield* quiet(repo, ["branch", "-D", branch])
  })

  /**
   * True when the copy holds something the project lacks: an uncommitted, untracked or git-ignored file (--ignored: a
   * local .env or installed packages are the agent's work too), or a commit on its branch that the project's HEAD
   * doesn't have. Any git error counts as "holds work", so nothing is thrown away unless it's sure.
   */
  const copyHoldsWork = Effect.fn("git.copyHoldsWork")(function* (repo: string, dir: string, branch: string) {
    if ((yield* git(dir, ["status", "--porcelain", "--ignored"])).trim()) return true
    return Number((yield* git(repo, ["rev-list", "--count", `HEAD..refs/heads/${branch}`])).trim()) !== 0
  }, Effect.orElseSucceed(() => true))

  /**
   * A worktree of a channel (spec 030, the Worktrees tab): its base, how far ahead and behind it is, what it changed
   * against the base (commits and what is still uncommitted in its folder), and whether joining it would conflict.
   */
  const worktreeSummary = Effect.fn("git.worktreeSummary")(function* (repo: string, dir: string, branch: string) {
    const base = yield* baseBranch(repo)
    const open = parseShortstat(yield* quiet(dir, ["diff", "--shortstat", "HEAD"]))
    if (!base) return { base, ahead: 0, behind: 0, ...open, conflict: false }
    const [behind = 0, ahead = 0] = (yield* word(repo, ["rev-list", "--left-right", "--count", `${base}...${branch}`])).split(/\s+/).map(Number)
    const committed = parseShortstat(yield* quiet(repo, ["diff", "--shortstat", `${base}...${branch}`]))
    // merge-tree (git ≥ 2.38) answers 1 when the two sides conflict, without touching any folder.
    const conflict = (yield* local(repo, ["merge-tree", "--write-tree", "--name-only", base, branch])).code === 1
    return { base, ahead, behind, files: committed.files + open.files, added: committed.added + open.added, removed: committed.removed + open.removed, conflict }
  })

  return {
    status, repository, origin, uncommitted, isRepo, isRoot, commit, push, createPr, switchToNewBranch, checkout, branches, commitFiles, commitDraftPrompt, prDraftPrompt,
    addWorktree, removeWorktree, mergeWorktree, discardWorktree, copyHoldsWork, worktreeSummary
  } as const
})

/** Git in the projects' folders. Needs the data folder, which the sandbox closes. */
export class Git extends Context.Service<Git, Effect.Success<typeof makeGit>>()("Git") {
  static layer = Layer.effect(Git, makeGit).pipe(Layer.provide(BunServices.layer))
}

// Git from the chat (the project's own repository, in the folder the chat's agents work in): where the branch is,
// what changed, and the three steps that ship it — commit, push, open a pull request (GitHub, through the `gh`
// CLI when it is installed and signed in). Messages are written by the person or drafted by the chat's model from
// the diff, in the style of the repository's recent commits. Nothing here runs without the person pressing it.
import type { GitStatus } from "@zorel/contracts"
import { mkdirSync, rmdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { which } from "./cli/index.ts"
import { readText } from "./fs-ops.ts"
import { clean, ghRepo, isNetworkUrl, local } from "./git-run.ts"
import { type Captured, capture } from "./proc.ts"

const MAX_DIFF = 40_000 // diff text handed to the model for a draft
const OUT_CAP = 2_000 // git's message kept for an error

export class GitFailed extends Error {}

const said = (cmd: string, { out, err, code }: Captured, allowFail = false): string => {
  if (code !== 0 && !allowFail) throw new GitFailed((err.trim() || out.trim() || `${cmd} exited with ${code}`).slice(0, OUT_CAP))
  return code === 0 ? out : ""
}
// In the sandbox (git-run.ts): the repository's config and hooks are the agents' to write.
const git = async (cwd: string, args: string[], allowFail = false, also: ReadonlyArray<string> = []) => said("git", await local(cwd, args, { also }), allowFail)

const ghPath = which("gh") // the GitHub CLI, if installed (looked up once)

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

export async function status(cwd: string): Promise<GitStatus> {
  const inside = (await git(cwd, ["rev-parse", "--is-inside-work-tree"], true)).trim() === "true"
  if (!inside) return { repo: false, branch: null, base: null, upstream: null, ahead: 0, behind: 0, files: [], remote: false, gh: false, pr: null, commits: [], conflicts: [] }
  const s = parsePorcelain(await git(cwd, ["status", "--porcelain=v1", "-b", "--untracked-files=all"]))
  const remote = (await git(cwd, ["remote"], true)).trim().length > 0
  let pr: GitStatus["pr"] = null
  if (ghPath && remote && s.branch) {
    const where = await prPlace(cwd, s.branch)
    const out = where ? (await capture([ghPath, "pr", "view", where.head, "--repo", where.repo, "--json", "number,url,state,title"], { cwd: tmpdir() })).out : ""
    try {
      const v = JSON.parse(out) as { number: number; url: string; state: string; title: string }
      pr = { number: v.number, url: v.url, state: v.state.toLowerCase(), title: v.title }
    } catch {} // no pull request for this branch, or gh isn't signed in
  }
  const conflicts = (await git(cwd, ["diff", "--name-only", "--diff-filter=U"], true)).split("\n").filter(Boolean)
  return { repo: true, ...s, base: await baseBranch(cwd), remote, gh: !!ghPath, pr, commits: parseLog(await git(cwd, ["log", "-15", "--format=%h%x1f%s%x1f%ct"], true), s.ahead), conflicts }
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

// Where a branch's pull request lives: the "upstream" remote when there is one (origin is then a fork of it), else origin,
// or the only remote. Told to gh by name, so gh never reads the repository.
async function prPlace(cwd: string, branch: string): Promise<{ repo: string; head: string } | undefined> {
  const names = (await git(cwd, ["remote"], true)).split("\n").filter(Boolean)
  const at = async (name: string | undefined) => (name ? ghRepo((await git(cwd, ["remote", "get-url", "--", name], true)).trim()) : undefined)
  const mine = await at(names.includes("origin") ? "origin" : names[0])
  const theirs = names.includes("upstream") ? await at("upstream") : undefined
  if (!mine) return undefined
  return theirs && theirs !== mine ? { repo: theirs, head: `${mine.split("/").at(-2)}:${branch}` } : { repo: mine, head: branch }
}

// Everything in the folder goes into the commit (what the panel shows is what gets committed).
export async function commit(cwd: string, message: string) {
  await git(cwd, ["add", "-A"])
  await committing(cwd, ["commit", "-m", message])
  return (await git(cwd, ["rev-parse", "--short", "HEAD"])).trim()
}

// A command that makes a commit. Its hooks run in the sandbox, where the person's signing keys aren't: when their git
// signs commits, the commit is made unsigned there and signed after, outside, with nothing of the repository read.
async function committing(cwd: string, args: string[]) {
  const signs = (await git(cwd, ["config", "--type=bool", "--get", "commit.gpgsign"], true)).trim() === "true"
  await git(cwd, signs ? ["-c", "commit.gpgsign=false", ...args] : args)
  if (signs) await sign(cwd)
}
async function sign(cwd: string) {
  const get = async (format: string) => (await git(cwd, ["show", "-s", `--format=${format}`, "HEAD"])).replace(/\n$/, "")
  const [old, tree, parents, message, key] = [await get("%H"), await get("%T"), await get("%P"), await get("%B"), (await git(cwd, ["config", "--get", "user.signingkey"], true)).trim()]
  const [an, ae, ad, cn, ce, cd] = (await get("%an%x00%ae%x00%ad%x00%cn%x00%ce%x00%cd")).split("\0")
  const who = { GIT_AUTHOR_NAME: an!, GIT_AUTHOR_EMAIL: ae!, GIT_AUTHOR_DATE: ad!, GIT_COMMITTER_NAME: cn!, GIT_COMMITTER_EMAIL: ce!, GIT_COMMITTER_DATE: cd! }
  const signed = await clean(cwd, async (run) => {
    const made = said("git", await run(["git", ...(key && !key.startsWith("-") ? ["-c", `user.signingkey=${key}`] : []), "commit-tree", "-S", ...parents.split(" ").filter(Boolean).flatMap((p) => ["-p", p]), "-m", message, tree], who)).trim()
    return said("git", await run(["git", "cat-file", "commit", made]))
  })
  const id = said("git", await local(cwd, ["hash-object", "-t", "commit", "-w", "--stdin"], { stdin: signed })).trim()
  await git(cwd, ["update-ref", "HEAD", id, old])
}

// To the branch's upstream, or a new one of the same name on origin. The push itself carries the person's keys, so it
// runs outside the sandbox and away from the repository (git-run.ts `clean`): its hooks don't run.
export async function push(cwd: string) {
  const s = await status(cwd)
  if (!s.branch) throw new GitFailed("Not on a branch.")
  const setting = async (key: string) => (await git(cwd, ["config", "--get", `branch.${s.branch}.${key}`], true)).trim()
  const remote = (s.upstream && (await setting("remote"))) || "origin"
  const target = (s.upstream && (await setting("merge"))) || `refs/heads/${s.branch}`
  if (target !== `refs/heads/${s.branch}`) throw new GitFailed(`This branch follows ${s.upstream}, which has another name: push it from a terminal to say where it goes.`)
  const url = (await git(cwd, ["remote", "get-url", "--push", "--", remote])).trim()
  if (!isNetworkUrl(url)) throw new GitFailed("This remote isn't an address on the network: push it from a terminal.")
  const sha = (await git(cwd, ["rev-parse", "HEAD"])).trim()
  await clean(cwd, async (run) => said("git", await run(["git", "push", "--", url, `${sha}:${target}`])))
  await git(cwd, ["update-ref", `refs/remotes/${remote}/${s.branch}`, sha])
  if (!s.upstream) await git(cwd, ["branch", `--set-upstream-to=${remote}/${s.branch}`], true)
}

export async function createPr(cwd: string, title: string, body: string) {
  if (!ghPath) throw new GitFailed("The GitHub CLI (gh) is not installed.")
  await push(cwd)
  const where = await prPlace(cwd, (await status(cwd)).branch ?? "")
  if (!where) throw new GitFailed("This remote isn't a repository gh can open a pull request in.")
  const out = said("gh", await capture([ghPath, "pr", "create", "--repo", where.repo, "--head", where.head, "--title", title, "--body", body], { cwd: tmpdir() }))
  return out.trim().split("\n").at(-1) ?? ""
}

// A new branch from where the folder is now (the changes come along).
export async function switchToNewBranch(cwd: string, name: string) {
  await git(cwd, ["check-ref-format", "--branch", name])
  await git(cwd, ["switch", "-c", name])
}

// The local branches, and which one the folder is on.
export async function branches(cwd: string) {
  const out = await git(cwd, ["for-each-ref", "--format=%(HEAD)%09%(refname:short)", "refs/heads"])
  return out.split("\n").filter(Boolean).map((line) => {
    const [head = "", name = ""] = line.split("\t")
    return { name, current: head === "*" }
  })
}

// The folder moves to an existing branch; git refuses when the uncommitted changes would be lost.
export async function checkout(cwd: string, name: string) {
  await git(cwd, ["check-ref-format", "--branch", name])
  await git(cwd, ["switch", name])
}

// The files one commit changed (`--name-status` lines: "M\tpath", or "R100\told\tnew" for a rename).
export async function commitFiles(cwd: string, sha: string) {
  const out = await git(cwd, ["show", "--name-status", "--format=", sha])
  return out.split("\n").filter(Boolean).map((line) => {
    const [code = "", from = "", to] = line.split("\t")
    if (code.startsWith("R")) return { path: to ?? from, status: "renamed" as const }
    return { path: from, status: code === "A" ? ("added" as const) : code === "D" ? ("deleted" as const) : ("modified" as const) }
  })
}

// ---------- drafts: what the model reads to write a message ----------

const clip = (s: string) => (s.length > MAX_DIFF ? `${s.slice(0, MAX_DIFF)}\n[… diff cut at ${MAX_DIFF} characters]` : s)

// A new file's start, read as the Files panel reads it: a link that leaves the folder gives nothing.
const untrackedText = (cwd: string, path: string) => {
  try {
    return (readText(cwd, path).contents ?? "").slice(0, 4000)
  } catch {
    return ""
  }
}

export async function commitDraftPrompt(cwd: string) {
  // The diff against the last commit, plus new files (read, not staged: the index is left as it is).
  const [tracked, untracked, log] = await Promise.all([
    git(cwd, ["diff", "HEAD"], true),
    git(cwd, ["ls-files", "--others", "--exclude-standard"], true),
    git(cwd, ["log", "-12", "--format=%B%n---"], true)
  ])
  const added = (
    untracked.split("\n").filter(Boolean).slice(0, 50).map((f) => `new file ${f}\n${untrackedText(cwd, f)}`)
  )
  const diff = [tracked, ...added].join("\n")
  if (!diff.trim()) throw new GitFailed("Nothing to commit.")
  return [
    "Write the commit message for this diff, in the style of the repository's recent commits below (language, length, prefixes, trailers).",
    "Answer with the message only: a subject line, then a blank line and a short body if it helps. No code fences.",
    `Recent commits:\n${log.trim() || "(none)"}`,
    `Diff:\n${clip(diff)}`
  ].join("\n\n")
}

// The default branch: origin's HEAD when known, else main or master if one exists.
async function baseBranch(cwd: string): Promise<string | null> {
  const head = (await git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], true)).trim()
  if (head) return head.replace(/^origin\//, "")
  for (const b of ["main", "master"]) if ((await git(cwd, ["rev-parse", "--verify", "--quiet", b], true)).trim()) return b
  return null
}

export async function prDraftPrompt(cwd: string) {
  const base = `origin/${(await baseBranch(cwd)) ?? "main"}`
  const [log, stat] = await Promise.all([git(cwd, ["log", `${base}..HEAD`, "--format=%B%n---"], true), git(cwd, ["diff", `${base}...HEAD`, "--stat"], true)])
  if (!log.trim()) throw new GitFailed(`No commits ahead of ${base}.`)
  return [
    "Write the pull request for these commits.",
    'Answer with JSON only: {"title": "…", "body": "…"}. The body is short markdown: what changed and why, then how it was tested if the commits say.',
    `Commits:\n${clip(log)}`,
    `Files:\n${stat}`
  ].join("\n\n")
}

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

// ---------- worktrees: a chat on its own branch, in its own folder ----------

// A worktree of the repository at `repo`: on that branch when it exists (a chat coming back to its branch),
// else on a new branch from the current HEAD.
export async function addWorktree(repo: string, dir: string, branch: string) {
  await git(repo, ["check-ref-format", "--branch", branch])
  const exists = (await git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], true)).trim()
  mkdirSync(dir, { recursive: true }) // the sandbox opens a folder that is there; git takes an empty one
  await git(repo, ["worktree", "add", ...(exists ? [dir, branch] : ["-b", branch, dir])], false, [dir]).catch((e) => {
    dropEmpty(dir)
    throw e
  })
}

// The folder, when it is empty: never what someone left in it.
const dropEmpty = (dir: string) => {
  try {
    rmdirSync(dir)
  } catch {} // not empty, or already gone
}

// Removes the worktree when nothing in it is uncommitted (the branch and its commits stay). Returns false and
// leaves it when it has changes, so no work is lost.
export async function removeWorktree(repo: string, dir: string, force = false): Promise<boolean> {
  if (!force && (await git(dir, ["status", "--porcelain"], true)).trim()) return false
  await git(repo, ["worktree", "remove", ...(force ? ["--force"] : []), dir], true, [dir])
  dropEmpty(dir) // in bubblewrap git empties it and can't remove the folder itself
  await git(repo, ["worktree", "prune"], true)
  return true
}

// Whether `dir` is inside a git work tree.
export const isRepo = async (dir: string) => (await git(dir, ["rev-parse", "--is-inside-work-tree"], true)).trim() === "true"

// An agent's own worktree (spec 016) back into the folder it came from: what it left uncommitted is committed on its
// branch first, then the branch is merged with a merge commit. A conflict aborts the merge, so the folder stays as it
// was, and throws. After a merge the worktree and its branch go.
export async function mergeWorktree(into: string, dir: string, branch: string, message: string) {
  if ((await git(dir, ["status", "--porcelain"], true)).trim()) {
    await git(dir, ["add", "-A"])
    await committing(dir, ["commit", "-m", message])
  }
  try {
    await committing(into, ["merge", "--no-ff", "--no-edit", branch])
  } catch (e) {
    await git(into, ["merge", "--abort"], true)
    throw e
  }
  await removeWorktree(into, dir, true)
  await git(into, ["branch", "-d", branch], true)
}

// An agent's own worktree thrown away, with its branch.
export async function discardWorktree(repo: string, dir: string, branch: string) {
  await removeWorktree(repo, dir, true)
  await git(repo, ["branch", "-D", branch], true)
}

// True when the copy holds nothing the project lacks: no uncommitted, untracked or git-ignored file (--ignored: a local
// .env or installed packages are the agent's work too), and no commit on its branch that the project's HEAD doesn't
// have. Any git error counts as "holds work", so nothing is thrown away unless it's sure.
export async function copyHoldsWork(repo: string, dir: string, branch: string): Promise<boolean> {
  try {
    if ((await git(dir, ["status", "--porcelain", "--ignored"])).trim()) return true
    const ahead = (await git(repo, ["rev-list", "--count", `HEAD..refs/heads/${branch}`])).trim()
    return Number(ahead) !== 0
  } catch {
    return true
  }
}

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

// A worktree of a channel (spec 030, the Worktrees tab): its base, how far ahead and behind it is, what it changed
// against the base (commits and what is still uncommitted in its folder), and whether joining it would conflict.
export async function worktreeSummary(repo: string, dir: string, branch: string) {
  const base = await baseBranch(repo)
  const [behind = 0, ahead = 0] = base ? (await git(repo, ["rev-list", "--left-right", "--count", `${base}...${branch}`], true)).trim().split(/\s+/).map(Number) : []
  const committed = base ? parseShortstat(await git(repo, ["diff", "--shortstat", `${base}...${branch}`], true)) : { files: 0, added: 0, removed: 0 }
  const open = parseShortstat(await git(dir, ["diff", "--shortstat", "HEAD"], true))
  // merge-tree (git ≥ 2.38) answers 1 when the two sides conflict, without touching any folder.
  const conflict = base ? (await local(repo, ["merge-tree", "--write-tree", "--name-only", base, branch])).code === 1 : false
  return { base, ahead, behind, files: committed.files + open.files, added: committed.added + open.added, removed: committed.removed + open.removed, conflict }
}

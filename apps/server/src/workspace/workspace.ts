// Workspace (ARCHITECTURE §9.1, D17 port): where a project's agents work, and the checkpoints of each turn.
// The project's own git repository is never touched. Zorel keeps a shadow repository per project in its data
// folder (GIT_DIR there, GIT_WORK_TREE = the project folder) and records a git tree before and after every
// turn. The diff of a turn and its undo come from those two trees, the same for every harness.
// Ignored files (the project's .gitignore, plus node_modules) are outside the checkpoints, but for the ones the project's
// git follows all the same.
import { type FileChange, type FileDiff, type Project, WorkspaceInvalid, type WorkspaceFile, MAX_WORKSPACE_FILES } from "@zorel/contracts"
import { BunServices } from "@effect/platform-bun"
import { Context, Data, Effect, FileSystem, Layer, type PlatformError, Semaphore } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve, sep } from "node:path"
import { projectFor } from "#server/memory/chat"
import { DataDir } from "#server/storage/data-dir"
import { runToEnd } from "#server/lib/command"
import { Store } from "#server/db"
import { which } from "#server/cli/index"

const EXCLUDE = ["node_modules/", ".DS_Store"].join("\n")
type Status = FileChange["status"]
export class GitError extends Data.TaggedError("GitError")<{ readonly message: string }> {}
export type Failed = GitError | PlatformError.PlatformError
type OnDisk = Project & { readonly path: string }
const STATUS: Record<string, Status> = { A: "added", M: "modified", D: "deleted", T: "modified" }

/** What joining a copy came to. conflicts: both sides changed the same place; the copy has it marked, over the project's files as they are (`base`). marks: conflict marks still in the copy, so nothing was joined. */
export type Joined = { readonly changes: ReadonlyArray<FileChange> } | { readonly conflicts: ReadonlyArray<string>; readonly base: string } | { readonly marks: ReadonlyArray<string> }
const names = (out: string) => out.split("\0").filter(Boolean)
// The index of the project's own git: of the repository in the folder, or of a worktree (its .git is a file that says where).
const indexOf = (path: string) => {
  const dot = join(path, ".git")
  const at = lstatSync(dot, { throwIfNoEntry: false })
  const index = at && join(at.isFile() ? resolve(path, readFileSync(dot, "utf8").replace(/^gitdir:/, "").trim()) : dot, "index")
  return index && existsSync(index) ? index : undefined
}

interface WorkspaceService {
  // The folder as stored: absolute, real, an existing directory, and not one agents must never own.
  readonly validate: (path: string) => Effect.Effect<string, WorkspaceInvalid>
  // Where a chat's agents work: the project folder, or an empty Zorel folder for the chat.
  readonly cwdOf: (chatId: string, project: Project | undefined) => string
  // Checkpoint of the project folder (a git tree id); null when there's no folder or no git.
  readonly snapshot: (project: Project | undefined) => Effect.Effect<string | null>
  readonly changes: (projectId: string, before: string, after: string) => Effect.Effect<FileChange[]>
  readonly diff: (projectId: string, before: string, after: string) => Effect.Effect<FileDiff[]>
  // Puts the files the turn changed back as they were before it. Refuses (returns the files) when any of
  // them changed after the turn, so nobody's later work is lost.
  readonly restore: (project: Project, before: string, after: string) => Effect.Effect<{ readonly conflicts: ReadonlyArray<string> }>
  readonly files: (project: Project, since: string | null) => Effect.Effect<WorkspaceFile[]>
  // A new copy gets the project folder's files as they are now, with what isn't committed yet. Answers the checkpoint
  // both have (spec 060).
  readonly fillCopy: (project: Project, copy: string) => Effect.Effect<string, Failed>
  // What the copy changed since `base` goes into the project folder, next to what changed there meanwhile: every file or
  // none, and never a commit.
  readonly joinCopy: (project: Project, copy: string, base: string) => Effect.Effect<Joined, Failed>
}

export class Workspace extends Context.Service<Workspace, WorkspaceService>()("Workspace") {
  static layer = Layer.effect(
    Workspace,
    Effect.gen(function* () {
      const dataDir = resolve(yield* DataDir)
      const gitBin = which("git")
      const fs = yield* FileSystem.FileSystem
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const locks = new Map<string, Semaphore.Semaphore>()
      const lockOf = (id: string) => {
        let l = locks.get(id)
        if (!l) {
          l = Semaphore.makeUnsafe(1)
          locks.set(id, l)
        }
        return l
      }
      const gitDir = (projectId: string) => join(dataDir, "workspaces", `${projectId}.git`)

      // Runs git on the shadow repository of a project; `git` fails with git's message, `ran` gives the exit code too.
      const ran = (projectId: string, workTree: string, args: ReadonlyArray<string>, index?: string) =>
        runToEnd(
          ChildProcess.make(gitBin!, ["-c", "core.quotepath=false", "-c", "core.autocrlf=false", "-c", "core.fsmonitor=false", ...args], {
            cwd: workTree,
            env: { GIT_DIR: gitDir(projectId), GIT_WORK_TREE: workTree, GIT_AUTHOR_NAME: "Zorel", GIT_AUTHOR_EMAIL: "zorel@localhost", GIT_COMMITTER_NAME: "Zorel", GIT_COMMITTER_EMAIL: "zorel@localhost", ...(index && { GIT_INDEX_FILE: index }) },
            extendEnv: true,
            stdin: "ignore",
            forceKillAfter: "5 seconds"
          })
        ).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)
        )
      const git = (projectId: string, workTree: string, args: ReadonlyArray<string>): Effect.Effect<string, Failed> =>
        Effect.flatMap(ran(projectId, workTree, args), (r) => (r.code === 0 ? Effect.succeed(r.out) : Effect.fail(new GitError({ message: `git ${args[0]}: ${r.err.trim() || `exit ${r.code}`}` }))))
      // The exclude file is written last and git's template (which has one) isn't used: there, the repository is whole.
      // One cut in the middle would otherwise take node_modules into the checkpoints.
      const ensure = Effect.fnUntraced(function* (project: OnDisk) {
        const info = join(gitDir(project.id), "info")
        if (yield* fs.exists(join(info, "exclude"))) return
        yield* fs.makeDirectory(info, { recursive: true })
        yield* git(project.id, project.path, ["init", "--quiet", "--template="])
        yield* fs.writeFileString(join(info, "exclude"), `${EXCLUDE}\n`)
      })
      // Runs git on many files at once: their names go in a file, taken as they are. In `[id].tsx` git would see a pattern,
      // and write over `i.tsx` too.
      const onFiles = Effect.fnUntraced(function* (p: OnDisk, files: ReadonlyArray<string>, args: ReadonlyArray<string>) {
        if (!files.length) return
        const listed = join(gitDir(p.id), "zorel-files")
        yield* fs.writeFileString(listed, files.join("\0"))
        yield* git(p.id, p.path, ["--literal-pathspecs", args[0]!, `--pathspec-from-file=${listed}`, "--pathspec-file-nul", ...args.slice(1)])
      })
      // Files the project's git follows although a rule ignores them (a committed dist/). Its index is read with this
      // repository's settings, never with its own: agents can write those, and they can name programs to run.
      const followed = Effect.fnUntraced(function* (p: OnDisk) {
        const index = indexOf(p.path)
        if (!index) return []
        const r = yield* ran(p.id, p.path, ["ls-files", "-z", "--cached", "--ignored", "--exclude-standard"], index)
        if (r.code !== 0) yield* Effect.logWarning("ignored files the project's git follows are not in the checkpoint", { projectId: p.id, error: r.err.trim() })
        return r.code === 0 ? names(r.out).filter((f) => lstatSync(join(p.path, f), { throwIfNoEntry: false })) : []
      })
      const treeNow = Effect.fnUntraced(function* (project: OnDisk) {
        yield* ensure(project)
        // Only this service writes here, one at a time: a lock found now is of a git that was killed, and would stop
        // every later checkpoint of the project.
        yield* fs.remove(join(gitDir(project.id), "index.lock"), { force: true })
        yield* git(project.id, project.path, ["add", "--all", "--", "."])
        yield* onFiles(project, yield* followed(project), ["add", "--force"])
        return (yield* git(project.id, project.path, ["write-tree"])).trim()
      })
      const withPath = (p: Project | undefined): OnDisk | undefined => (p?.path && gitBin && existsSync(p.path) ? (p as OnDisk) : undefined)

      const nameStatus = (projectId: string, workTree: string, a: string, b: string) =>
        Effect.map(git(projectId, workTree, ["diff", "--no-renames", "--name-status", "-z", a, b]), (out) => {
          const parts = out.split("\0").filter(Boolean)
          const map = new Map<string, Status>()
          for (let i = 0; i + 1 < parts.length; i += 2) map.set(parts[i + 1]!, STATUS[parts[i]![0]!] ?? "modified")
          return map
        })
      // Tree-to-tree diffs don't read the work tree; any folder works as one.
      const changesOf = Effect.fnUntraced(function* (projectId: string, before: string, after: string): Effect.fn.Return<FileChange[], Failed> {
        if (before === after || !gitBin) return []
        const status = yield* nameStatus(projectId, dataDir, before, after)
        const numstat = yield* git(projectId, dataDir, ["diff", "--no-renames", "--numstat", "-z", before, after])
        return numstat
          .split("\0")
          .filter(Boolean)
          .map((line) => {
            const [added, removed, path] = line.split("\t") as [string, string, string]
            return { path, added: Number(added) || 0, removed: Number(removed) || 0, status: status.get(path) ?? "modified" }
          })
      })
      // The touched files as `tree` has them; the ones marked `gone` aren't in it.
      const put = Effect.fnUntraced(function* (p: OnDisk, touched: ReadonlyMap<string, Status>, tree: string, gone: Status) {
        for (const [file, s] of touched) if (s === gone) yield* fs.remove(join(p.path, file), { force: true })
        yield* onFiles(p, [...touched].flatMap(([file, s]) => (s === gone ? [] : [file])), ["checkout", tree])
      })
      // The folder goes from one checkpoint to another: all the files or none.
      const swap = Effect.fnUntraced(function* (p: OnDisk, from: string, to: string) {
        const touched = yield* nameStatus(p.id, p.path, from, to)
        yield* Effect.uninterruptible(
          put(p, touched, to, "deleted").pipe(
            Effect.onError(() => Effect.catch(put(p, touched, from, "added"), (e) => Effect.logError("files not put back", { projectId: p.id, error: e.message })))
          )
        )
      })
      // The project and a copy of it, one at a time with every other checkpoint of the project.
      const withCopy = <A>(project: Project, copy: string, use: (p: OnDisk, c: OnDisk) => Effect.Effect<A, Failed>): Effect.Effect<A, Failed> =>
        Effect.suspend(() => {
          const [p, c] = [withPath(project), withPath({ ...project, path: copy })]
          return p && c ? lockOf(p.id).withPermits(1)(use(p, c)) : Effect.fail(new GitError({ message: "The project folder or the copy is gone." }))
        })

      const service: WorkspaceService = {
        validate: (raw) =>
          Effect.suspend(() => {
            if (!isAbsolute(raw)) return Effect.fail(new WorkspaceInvalid({ reason: "relative" }))
            if (!existsSync(raw)) return Effect.fail(new WorkspaceInvalid({ reason: "missing" }))
            const real = realpathSync(raw)
            if (!statSync(real).isDirectory()) return Effect.fail(new WorkspaceInvalid({ reason: "not_directory" }))
            const home = realpathSync(homedir())
            const data = existsSync(dataDir) ? realpathSync(dataDir) : dataDir
            if (real === sep || real === home || real === data || real.startsWith(data + sep)) return Effect.fail(new WorkspaceInvalid({ reason: "forbidden" }))
            return Effect.succeed(real)
          }),
        cwdOf: (chatId, project) => withPath(project)?.path ?? join(dataDir, "runs", chatId),
        snapshot: (project) => {
          const p = withPath(project)
          if (!p) return Effect.succeed(null)
          return lockOf(p.id).withPermits(1)(
            treeNow(p).pipe(
              Effect.tapError((e) => Effect.logWarning("workspace checkpoint failed", { projectId: p.id, error: e.message })),
              Effect.orElseSucceed(() => null)
            )
          )
        },
        changes: (projectId, before, after) => Effect.orDie(changesOf(projectId, before, after)),
        diff: (projectId, before, after) =>
          Effect.gen(function* () {
            const changes = yield* changesOf(projectId, before, after)
            if (!changes.length) return []
            const patch = yield* git(projectId, dataDir, ["diff", "--no-renames", "--no-color", before, after])
            const byPath = new Map<string, string>()
            for (const chunk of patch.split(/^(?=diff --git )/m)) {
              const m = /^diff --git a\/(.+?) b\/(.+)$/m.exec(chunk)
              if (m) byPath.set(m[2]!, chunk)
            }
            return changes.map((c) => ({ ...c, patch: byPath.get(c.path) ?? "" }))
          }).pipe(Effect.orDie),
        restore: (project, before, after) => {
          const p = withPath(project)
          if (!p) return Effect.succeed({ conflicts: [] })
          return lockOf(p.id).withPermits(1)(
            Effect.gen(function* () {
              const touched = yield* nameStatus(p.id, p.path, before, after)
              const now = yield* treeNow(p)
              const later = yield* nameStatus(p.id, p.path, after, now)
              const conflicts = [...touched.keys()].filter((f) => later.has(f))
              if (conflicts.length) return { conflicts }
              // All of them or none: not left halfway, and one that can't be written puts the others back.
              yield* Effect.uninterruptible(
                put(p, touched, before, "added").pipe(
                  Effect.onError(() => Effect.catch(put(p, touched, after, "deleted"), (e) => Effect.logError("undo: files not put back", { projectId: p.id, error: e.message })))
                )
              )
              return { conflicts: [] }
            }).pipe(Effect.orDie)
          )
        },
        files: (project, since) => {
          const p = withPath(project)
          if (!p) return Effect.succeed([])
          return lockOf(p.id).withPermits(1)(
            Effect.gen(function* () {
              const now = yield* treeNow(p)
              const listed = (yield* git(p.id, p.path, ["ls-tree", "-r", "--name-only", "-z", now])).split("\0").filter(Boolean)
              const marks = since ? yield* nameStatus(p.id, p.path, since, now) : new Map<string, Status>()
              const deleted = [...marks].filter(([, s]) => s === "deleted").map(([f]) => f)
              return [...listed, ...deleted].slice(0, MAX_WORKSPACE_FILES).map((path) => ({ path, status: marks.get(path) ?? null }))
            }).pipe(Effect.orDie)
          )
        },
        fillCopy: (project, copy) =>
          withCopy(project, copy, (p, c) =>
            Effect.gen(function* () {
              const base = yield* treeNow(p)
              yield* swap(c, yield* treeNow(c), base)
              return base
            })
          ),
        joinCopy: (project, copy, base) =>
          withCopy(project, copy, (p, c) =>
            Effect.gen(function* () {
              const theirs = yield* treeNow(c)
              if (theirs === base) return { changes: [] }
              const marks = names(yield* git(p.id, dataDir, ["diff", "--name-only", "-z", "-G^(<<<<<<< project|>>>>>>> copy)", base, theirs]))
              if (marks.length) return { marks }
              const ours = yield* treeNow(p)
              // The names of the two sides are what git writes in the marks.
              const root = (yield* git(p.id, dataDir, ["commit-tree", base, "-m", "base"])).trim()
              for (const [side, tree] of [["project", ours], ["copy", theirs]] as const)
                yield* git(p.id, dataDir, ["update-ref", `refs/heads/${side}`, (yield* git(p.id, dataDir, ["commit-tree", tree, "-p", root, "-m", side])).trim()])
              const merge = yield* ran(p.id, dataDir, ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", "project", "copy"]) // git 2.38 or later
              const [merged, ...conflicts] = names(merge.out)
              if (merge.code > 1 || !merged) return yield* new GitError({ message: `git merge-tree: ${merge.err.trim() || `exit ${merge.code}`}` })
              if (merge.code === 1) {
                yield* swap(c, theirs, merged)
                return { conflicts, base: ours }
              }
              const changes = yield* changesOf(p.id, ours, merged)
              yield* swap(p, ours, merged)
              return { changes }
            })
          )
      }
      return service
    })
  ).pipe(Layer.provide(BunServices.layer))
}

// The folder a chat works in, for every route that reads its files: its project's, or its own worktree. undefined when
// the chat isn't there, so each route answers a missing chat as it sees fit.
export const chatFolder = (chatId: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.chat(chatId)
    if (!chat) return undefined
    return (yield* Workspace).cwdOf(chat.id, projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined))
  })

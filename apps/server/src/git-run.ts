// How Zorel runs git in a folder that agents and the team can write. Such a repository's own config can name programs
// that plain git runs by itself (core.fsmonitor on a status, filters, hooks, an ssh command), as whoever runs git: the
// server. So there are two ways, and no third:
// - `local`: everything that reads or changes the repository runs in the agents' own sandbox (Seatbelt, bubblewrap):
//   what its config starts reaches no more than an agent does. Where there is no sandbox (Windows, a Linux without
//   bubblewrap) the keys that start programs are turned off instead, read just before: weaker, as a change between the
//   two reads would pass.
// - `clean`: what needs the person's keys (a push, a signature, gh) runs outside it, in a repository made for that one
//   command, which only borrows the objects: the project's config and hooks are never read.
// A process and a temporary repository live in a scope: whoever asked goes away, and they go too.
import { GitFailed } from "@zorel/contracts"
import { Cache, Effect, FileSystem, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { existsSync, lstatSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DataDir } from "./chat.ts"
import { bwrapArgs, bwrapPath } from "./engines/bwrap.ts"
import { confinement, gitCommonDir, real, within } from "./engines/fs-scope.ts"
import { SANDBOX_EXEC, seatbeltProfile } from "./engines/seatbelt.ts"
import { withoutAppEnv } from "./engines/session.ts"

export interface Ran {
  readonly code: number
  readonly out: string
  readonly err: string
}
/** Runs one of the person's own programs where `clean` put it. */
export type Run = (program: string, args: ReadonlyArray<string>, env?: Record<string, string>) => Effect.Effect<Ran, GitFailed>

const envOf = (more: Record<string, string | undefined> = {}) => ({ ...withoutAppEnv(process.env), GIT_TERMINAL_PROMPT: "0", ...more })
// Always: no watcher left running, no bare repository found by accident in a folder that has the shape of one.
const ALWAYS = ["-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit"]

// The folders a repository's git writes: its top folder and, for a worktree, the main repository's .git (only when that
// one points back: fs-scope's gitCommonDir). A repository that holds the home (dotfiles) opens its .git, not the home.
function repositoryOf(cwd: string): string[] {
  const here = real(cwd)
  for (let dir = here; ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git")
    if (existsSync(dotGit)) {
      const top = within(dir, real(homedir())) && dir !== here ? [here, ...(lstatSync(dotGit).isDirectory() ? [dotGit] : [])] : [dir]
      const common = gitCommonDir(dir)
      return common ? [...top, common] : top
    }
    if (dirname(dir) === dir) return [here]
  }
}

const expand = (p: string) => resolve(p.replace(/^~(?=\/|$)/, homedir()))
const PATH_KEYS = new Set(["core.excludesfile", "core.attributesfile", "core.hookspath", "commit.template"])

// The keys of a repository's config that name a program (or where one is found), for where there is no sandbox.
const RUNS =
  /^(core\.(fsmonitor|hookspath|sshcommand|editor|pager|askpass|gitproxy|alternaterefscommand)|filter\..+\.(clean|smudge|process)|diff\.(external|.+\.(command|textconv))|merge\..+\.driver|(credential|gpg)(\..+)?\.(helper|program|defaultkeycommand)|sequence\.editor|interactive\.difffilter|pager\..+|remote\..+\.(uploadpack|receivepack|vcs)|uploadpack\.packobjectshook|protocol\..*allow|submodule\..+\.update)$/

export const makeGitRun = Effect.gen(function* () {
  const dataDir = yield* DataDir
  const fs = yield* FileSystem.FileSystem
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

  // A command to its end, with what it printed. One that can't start (no git, no such folder) says so as git would.
  const run = (command: ChildProcess.Command): Effect.Effect<Ran, GitFailed> =>
    Effect.gen(function* () {
      const child = yield* spawner.spawn(command)
      const text = (s: typeof child.stdout) => Stream.mkString(Stream.decodeText(s))
      const [out, err, code] = yield* Effect.all([text(child.stdout), text(child.stderr), child.exitCode], { concurrency: "unbounded" })
      return { code, out, err }
    }).pipe(Effect.scoped, Effect.mapError((e) => new GitFailed({ message: e.message })))

  // What the person's own git settings read (files they include, ignore lists, their hooks folder): open to read, or git
  // would stop on them, or take another identity. Never the repository's settings. Read again after a minute.
  const ownSettings = yield* Cache.make({
    capacity: 64,
    timeToLive: "1 minute",
    lookup: (cwd: string) =>
      run(ChildProcess.make("git", ["config", "--global", "--includes", "--show-origin", "--null", "--list"], { cwd, env: envOf(), stdin: "ignore" })).pipe(
        Effect.map(({ out }) => {
          const parts = out.split("\0")
          return parts.flatMap((origin, i) => {
            const [key = "", ...value] = (parts[i + 1] ?? "").split("\n")
            return i % 2 === 0 && origin.startsWith("file:") ? [{ file: expand(origin.slice(5)), key, value: value.join("\n") }] : []
          })
        })
      )
  })

  // The sandbox a command in `cwd` runs in; undefined where there is none.
  const sandbox = Effect.fnUntraced(function* (cwd: string, also: ReadonlyArray<string>) {
    const bwrap = bwrapPath()
    if (!bwrap && !(process.platform === "darwin" && existsSync(SANDBOX_EXEC))) return undefined
    const settings = yield* Cache.get(ownSettings, cwd)
    const read = [...new Set(settings.flatMap((s) => [s.file, ...(PATH_KEYS.has(s.key) && s.value ? [expand(s.value)] : [])]))]
    const [top = cwd, ...more] = repositoryOf(cwd)
    const box = confinement({ cwd: top, reach: { dataDir, workDir: top, filesDir: top }, access: "workspace", read, write: [...more, ...also, tmpdir(), "/tmp", "/private/tmp"] })
    return bwrap ? bwrapArgs(bwrap, box) : [SANDBOX_EXEC, "-p", seatbeltProfile(box)]
  })

  const switchedOff = Effect.fnUntraced(function* (cwd: string) {
    const { out } = yield* run(ChildProcess.make("git", ["config", "--local", "--includes", "--name-only", "--null", "--list"], { cwd, env: envOf(), stdin: "ignore" }))
    const hooks = (yield* Cache.get(ownSettings, cwd)).findLast((s) => s.key === "core.hookspath")?.value
    const keys = [...new Set(out.split("\0").filter((k) => RUNS.test(k.toLowerCase())))]
    return [...keys.flatMap((k) => ["-c", `${k}=`]), "-c", `core.hooksPath=${hooks || "/dev/null"}`, "-c", "submodule.recurse=false"]
  })

  /** git in the project's repository. `also`: other folders it writes (a worktree made or removed). */
  const local = Effect.fn("git.local")(function* (cwd: string, args: ReadonlyArray<string>, o: { readonly also?: ReadonlyArray<string>; readonly stdin?: string } = {}) {
    const box = yield* sandbox(cwd, o.also ?? [])
    const inBwrap = box !== undefined && box[0] !== SANDBOX_EXEC
    const git = ChildProcess.make("git", [...ALWAYS, ...(box ? [] : yield* switchedOff(cwd)), ...args], {
      cwd,
      // bubblewrap ends everything it started when it ends (its own pid namespace). A process group on top would be waited
      // for a second each time in a container with no init, where what it leaves is never reaped.
      ...(inBwrap && { detached: false }),
      env: envOf({ SSH_AUTH_SOCK: undefined, GPG_AGENT_INFO: undefined }), // no key holder within reach of what the repository may start
      stdin: o.stdin === undefined ? "ignore" : Stream.encodeText(Stream.make(o.stdin))
    })
    return yield* run(box ? ChildProcess.prefix(git, box[0]!, box.slice(1)) : git)
  })

  /** The person's own programs (git, gh) in a repository of their own that borrows the project's objects. */
  const clean = <A>(cwd: string, use: (run: Run) => Effect.Effect<A, GitFailed>) =>
    Effect.gen(function* () {
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "zorel-git-" })
      const here: Run = (program, args, env) => run(ChildProcess.make(program, args, { cwd: dir, env: envOf({ GIT_ALLOW_PROTOCOL: "https:http:ssh:git", ...env }), stdin: "ignore" }))
      const format = (yield* local(cwd, ["rev-parse", "--show-object-format"])).out.trim()
      yield* here("git", ["init", "--quiet", "--bare", "--template=", ...(format === "sha256" ? ["--object-format=sha256"] : []), "."])
      const objects = (yield* local(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "objects"])).out.trim()
      if (objects) {
        yield* fs.makeDirectory(join(dir, "objects", "info"), { recursive: true })
        yield* fs.writeFileString(join(dir, "objects", "info", "alternates"), `${objects}\n`)
      }
      return yield* use(here)
    }).pipe(Effect.scoped, Effect.catchTag("PlatformError", (e) => Effect.fail(new GitFailed({ message: e.message }))), Effect.withSpan("git.clean"))

  return { local, clean } as const
})

/** A remote a push may reach with the person's keys: on the network, never a program or a folder of this computer. */
export const isNetworkUrl = (url: string) => /^(https?|ssh|git):\/\/[^-\s]/i.test(url) || (/^([\w.+-]+@)?[A-Za-z0-9][\w.-]+:[^:\\]/.test(url) && !/::|:\/\//.test(url))

/** A remote's repository as gh names it ("[host/]owner/name"); undefined when the address has no such shape. */
export function ghRepo(url: string): string | undefined {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|(?:[^@/\s]+@)?)([A-Za-z0-9][\w.-]*)(?::\d+(?=\/))?[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url)
  if (!m) return undefined
  const [, host, owner, name] = m
  return host === "github.com" ? `${owner}/${name}` : `${host}/${owner}/${name}`
}

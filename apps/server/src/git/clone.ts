// A new project from a git repository: cloned into the folder the person chose (or ~/<repository name>), then that
// folder becomes the project's. What a URL may reach is limited, because the clone runs on the machine Zorel runs on:
// on a team server only https to public addresses (no file://, ext::, ssh with the server's keys, nor the server's
// own network or the cloud's metadata address); on this computer https and ssh too (your own keys). Never a password
// in the URL (it would stay in .git/config), and never a credential prompt (the clone fails instead of hanging). A
// private GitHub repository opens on a server with the GitHub the person connected (github.ts).
import { GitFailed } from "@zorel/contracts"
import { Effect, Exit, FileSystem } from "effect"
import { ChildProcess } from "effect/process"
import { lookup } from "node:dns/promises"
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve, sep } from "node:path"
import { runToEnd } from "#server/lib/command"
import { folderName } from "#server/computer/computer"
import { which } from "#server/cli/index"

// git works in a folder with this name inside the project's, and what it made moves up once it is whole. Only such a
// folder is ever deleted, so nothing of the person's can be.
const WORK = ".zorel-clone-"
// ssh://git@host/path or git@host:path
const SSH = /^(?:ssh:\/\/[^\s/]+\/\S+|[\w.-]+@[\w.-]+:\S+)$/

/** Why this repository address can't be cloned here, or null. */
export function repoProblem(url: string, server: boolean): string | null {
  const raw = url.trim()
  if (SSH.test(raw)) return server ? "On a team server only https:// repositories can be cloned." : null
  if (!URL.canParse(raw)) return "That isn't a repository address (https://… or git@…)."
  const u = new URL(raw)
  if (u.protocol !== "https:") return "Only https:// (or ssh) repository addresses."
  if (u.username || u.password) return "Leave the user and password out of the address."
  return null
}

/** The folder name a repository suggests: "zorel" from https://github.com/me/zorel.git. */
export function repoName(url: string): string {
  const last =
    url
      .trim()
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "")
      .split(/[/:]/)
      .at(-1) ?? ""
  return folderName(last.replace(/\.git$/i, ""))
}

/** Whether an IP address is on a private, loopback, link-local or otherwise internal network. */
export function isInternal(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip
  const parts = v4.split(".").map(Number)
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts as [number, number, number, number]
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  }
  const v6 = ip.toLowerCase()
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)
}

/** On a team server, the repository's host must resolve only to public addresses. */
const publicHost = Effect.fnUntraced(function* (url: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "")
  // ponytail: checked when asked, git resolves again (DNS rebinding could slip by); a git proxy would close it.
  const found = yield* Effect.tryPromise({ try: () => lookup(host, { all: true }), catch: (e) => e }).pipe(
    Effect.catch((e) => Effect.as(Effect.logWarning("clone: host not found", host, String(e)), []))
  )
  if (!found.length) return "That repository's host wasn't found."
  return found.some((a) => isInternal(a.address)) ? "That address is on the server's own network; only public repositories can be cloned from here." : null
})

const isTaken = (dir: string) => existsSync(dir) && (!statSync(dir).isDirectory() || readdirSync(dir).some((f) => !f.startsWith(WORK)))

/** Where the clone goes: the folder asked for (~ is the home), else ~/<repository name>, or the first free ~/<name>-2, -3… */
export function cloneTarget(path: string | null | undefined, url: string, home = homedir()): string {
  const asked = path?.trim()
  const free = (name: string) => [name, ...Array.from({ length: 98 }, (_, i) => `${name}-${i + 2}`)].find((n) => !isTaken(join(home, n))) ?? name
  const raw = asked || `~/${free(repoName(url))}`
  return resolve(raw === "~" ? home : raw.startsWith("~/") ? join(home, raw.slice(2)) : raw)
}

const notEmpty = (dir: string) => `${dir} already exists and isn't empty: choose another folder.`

/** Why the clone can't go into `dest`, or null: its parent must exist, it must be new or empty, never home or data. */
export function targetProblem(dest: string, dataDir: string, home = homedir()): string | null {
  if (!isAbsolute(dest)) return "The folder must be a full path."
  const parent = dirname(dest)
  if (!existsSync(parent) || !statSync(parent).isDirectory()) return `${parent} doesn't exist.`
  const real = join(realpathSync(parent), dest.slice(parent.length + 1))
  const data = existsSync(dataDir) ? realpathSync(dataDir) : resolve(dataDir)
  if (real === sep || real === realpathSync(home) || real === data || real.startsWith(data + sep) || data.startsWith(real + sep)) return "That folder can't hold a project."
  // What a clone cut short left (Zorel was killed) doesn't count: the next one removes it.
  if (isTaken(real)) return notEmpty(real)
  return null
}

/** `env`: what signs git in, for this command only. `config`: `-c` settings the new repository keeps (github.ts). */
interface SignIn {
  readonly env?: Record<string, string>
  readonly config?: ReadonlyArray<string>
}

/**
 * Clones `url` into `dest` after the checks above and hands the folder to `use` (the project is made there). All or
 * nothing: a clone that fails or whose person leaves, or a `use` that fails, leaves the disk as it was.
 */
export const cloneRepo = Effect.fn("clone.repo")(function* <A, E, R>(url: string, dest: string, opts: { server: boolean; dataDir: string } & SignIn, use: (path: string) => Effect.Effect<A, E, R>) {
  const bad = repoProblem(url, opts.server) ?? targetProblem(dest, opts.dataDir) ?? (opts.server ? yield* publicHost(url.trim()) : null)
  if (bad) return yield* new GitFailed({ message: bad })
  return yield* gitClone(url.trim(), dest, opts.server ? "https" : "https:ssh", use, opts)
})

const gitFailed = (e: { readonly message: string }) => new GitFailed({ message: e.message })
// The folders being cloned into now, by their real path: a second clone there would take the first one's work for leftovers.
const busy = new Set<string>()

/** git clone with only `protocols` allowed (git's GIT_ALLOW_PROTOCOL) and no prompts. */
export const gitClone = Effect.fn("clone.git")(function* <A, E, R>(url: string, dest: string, protocols: string, use: (path: string) => Effect.Effect<A, E, R>, signIn: SignIn = {}) {
  const git = which("git")
  if (!git) return yield* new GitFailed({ message: "git isn't installed on this machine." })
  const fs = yield* FileSystem.FileSystem
  const quietly = <X, R2>(what: string, work: Effect.Effect<X, { readonly message: string }, R2>) => Effect.catch(work, (e) => Effect.logWarning(`clone: ${what} failed`, e.message))

  // Made here, the folder goes again if the clone isn't kept (empty by then); already there, it stays.
  yield* Effect.acquireRelease(
    fs.makeDirectory(dest).pipe(
      Effect.as(true),
      Effect.catch((e) => (e.reason._tag === "AlreadyExists" ? Effect.succeed(false) : Effect.fail(gitFailed(e))))
    ),
    (made, exit) => (made && Exit.isFailure(exit) && readdirSync(dest).length === 0 ? quietly("removing the folder", fs.remove(dest)) : Effect.void)
  )
  const root = realpathSync.native(dest)
  yield* Effect.acquireRelease(
    Effect.suspend(() => (busy.has(root) ? Effect.fail(new GitFailed({ message: `A repository is already being cloned into ${root}.` })) : Effect.sync(() => busy.add(root)))),
    () => Effect.sync(() => busy.delete(root))
  )
  const remove = (name: string) => quietly("removing its work folder", fs.remove(join(root, name), { recursive: true, force: true }))
  yield* Effect.forEach(readdirSync(root).filter((f) => f.startsWith(WORK)), remove)
  const name = `${WORK}${crypto.randomUUID()}`
  const work = join(root, name)
  yield* Effect.addFinalizer(() => remove(name))

  const { code, err } = yield* runToEnd(
    ChildProcess.make(git, ["clone", ...(signIn.config ?? []), "--", url, work], {
      stdin: "ignore",
      env: { GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: protocols, GIT_SSH_COMMAND: "ssh -o BatchMode=yes", ...signIn.env },
      extendEnv: true,
      forceKillAfter: "5 seconds"
    })
  ).pipe(
    Effect.mapError(gitFailed),
    Effect.timeoutOrElse({ duration: "10 minutes", orElse: () => Effect.fail(new GitFailed({ message: "The clone took more than 10 minutes." })) })
  )
  if (code !== 0) {
    const why = err.trim().split("\n").filter(Boolean).at(-1) ?? "git clone failed"
    return yield* new GitFailed({ message: why.replace(/^fatal:\s*/, "").replaceAll(work, dest) })
  }

  // From here it isn't left halfway: every file up, and `use` done, or every file back in the work folder.
  const moved: string[] = []
  return yield* Effect.gen(function* () {
    const made = readdirSync(work)
    if (made.some((f) => existsSync(join(root, f)))) return yield* new GitFailed({ message: notEmpty(root) }) // put there meanwhile
    for (const f of made) {
      yield* Effect.mapError(fs.rename(join(work, f), join(root, f)), gitFailed)
      moved.push(f)
    }
    return yield* use(root)
  }).pipe(
    Effect.onError(() => Effect.forEach(moved, (f) => quietly("putting it back", fs.rename(join(root, f), join(work, f))))),
    Effect.uninterruptible
  )
}, Effect.scoped)

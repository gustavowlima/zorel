// How Zorel runs git in a folder that agents and the team can write. Such a repository's own config can name programs
// that plain git runs by itself (core.fsmonitor on a status, filters, hooks, an ssh command), as whoever runs git: the
// server. So there are two ways, and no third:
// - `local`: everything that reads or changes the repository runs in the agents' own sandbox (Seatbelt, bubblewrap):
//   what its config starts reaches no more than an agent does. Where there is no sandbox (Windows, a Linux without
//   bubblewrap) the keys that start programs are turned off instead, read just before: weaker, as a change between the
//   two reads would pass.
// - `clean`: what needs the person's keys (a push, a signature, gh) runs outside it, in a repository made for that one
//   command, which only borrows the objects: the project's config and hooks are never read.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { bwrapArgs, bwrapPath } from "./engines/bwrap.ts"
import { confinement, gitCommonDir, real, within } from "./engines/fs-scope.ts"
import { SANDBOX_EXEC, seatbeltProfile } from "./engines/seatbelt.ts"
import { withoutAppEnv } from "./engines/session.ts"
import { type Captured, capture } from "./proc.ts"

let dataDir = join(homedir(), ".zorel")
/** The data folder the sandbox closes (Workspace.layer says it once). */
export const keepGitOutOf = (dir: string) => {
  dataDir = dir
}

const env = (more: Record<string, string> = {}) => ({ ...withoutAppEnv(process.env), GIT_TERMINAL_PROMPT: "0", ...more })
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

// What the person's own git settings read (files they include, ignore lists, their hooks folder): open to read, or git
// would stop on them, or take another identity. Never the repository's settings.
const own = new Map<string, Promise<Array<{ file: string; key: string; value: string }>>>()
function ownSettings(cwd: string) {
  const known = own.get(cwd)
  if (known) return known
  const read = capture(["git", "config", "--global", "--includes", "--show-origin", "--null", "--list"], { cwd, env: env() }).then(({ out }) => {
    const parts = out.split("\0")
    return parts.flatMap((origin, i) => {
      const [key = "", ...value] = (parts[i + 1] ?? "").split("\n")
      return i % 2 === 0 && origin.startsWith("file:") ? [{ file: expand(origin.slice(5)), key, value: value.join("\n") }] : []
    })
  })
  own.set(cwd, read)
  setTimeout(() => own.delete(cwd), 60_000).unref() // a setting changed is seen within a minute
  return read
}
const expand = (p: string) => resolve(p.replace(/^~(?=\/|$)/, homedir()))
const PATH_KEYS = new Set(["core.excludesfile", "core.attributesfile", "core.hookspath", "commit.template"])

async function sandbox(cwd: string, also: ReadonlyArray<string>): Promise<string[] | undefined> {
  const bwrap = bwrapPath()
  const seatbelt = process.platform === "darwin" && existsSync(SANDBOX_EXEC)
  if (!bwrap && !seatbelt) return undefined
  const settings = await ownSettings(cwd)
  const read = [...new Set(settings.flatMap((s) => [s.file, ...(PATH_KEYS.has(s.key) && s.value ? [expand(s.value)] : [])]))]
  const [top = cwd, ...more] = repositoryOf(cwd)
  const box = confinement({ cwd: top, reach: { dataDir, workDir: top, filesDir: top }, access: "workspace", read, write: [...more, ...also, tmpdir(), "/tmp", "/private/tmp"] })
  return bwrap ? bwrapArgs(bwrap, box) : [SANDBOX_EXEC, "-p", seatbeltProfile(box)]
}

// The keys of a repository's config that name a program (or where one is found), for where there is no sandbox.
const RUNS =
  /^(core\.(fsmonitor|hookspath|sshcommand|editor|pager|askpass|gitproxy|alternaterefscommand)|filter\..+\.(clean|smudge|process)|diff\.(external|.+\.(command|textconv))|merge\..+\.driver|(credential|gpg)(\..+)?\.(helper|program|defaultkeycommand)|sequence\.editor|interactive\.difffilter|pager\..+|remote\..+\.(uploadpack|receivepack|vcs)|uploadpack\.packobjectshook|protocol\..*allow|submodule\..+\.update)$/
async function switchedOff(cwd: string): Promise<string[]> {
  const { out } = await capture(["git", "config", "--local", "--includes", "--name-only", "--null", "--list"], { cwd, env: env() })
  const hooks = (await ownSettings(cwd)).findLast((s) => s.key === "core.hookspath")?.value
  return [...new Set(out.split("\0").filter((k) => RUNS.test(k.toLowerCase())))].flatMap((k) => ["-c", `${k}=`]).concat("-c", `core.hooksPath=${hooks || "/dev/null"}`, "-c", "submodule.recurse=false")
}

/** git in the project's repository. `also`: other folders it writes (a worktree made or removed). */
export async function local(cwd: string, args: string[], o: { also?: ReadonlyArray<string>; stdin?: string; env?: Record<string, string> } = {}): Promise<Captured> {
  const box = await sandbox(cwd, o.also ?? [])
  // No key holder within reach of what the repository may start.
  const { SSH_AUTH_SOCK: _, GPG_AGENT_INFO: __, ...rest } = env(o.env) as Record<string, string | undefined>
  const cmd = box ? [...box, "git", ...ALWAYS, ...args] : ["git", ...ALWAYS, ...(await switchedOff(cwd)), ...args]
  return capture(cmd, { cwd, env: rest, ...(o.stdin !== undefined && { stdin: o.stdin }) })
}

/** One of the person's own programs (git, gh) in a repository of its own that borrows the project's objects. */
export async function clean<A>(cwd: string, use: (run: (cmd: string[], more?: Record<string, string>) => Promise<Captured>) => Promise<A>): Promise<A> {
  const dir = mkdtempSync(join(tmpdir(), "zorel-git-"))
  try {
    const run = (cmd: string[], more?: Record<string, string>) => capture(cmd, { cwd: dir, env: env({ GIT_ALLOW_PROTOCOL: "https:http:ssh:git", ...more }) })
    const format = (await local(cwd, ["rev-parse", "--show-object-format"])).out.trim()
    await run(["git", "init", "--quiet", "--bare", "--template=", ...(format === "sha256" ? ["--object-format=sha256"] : []), "."])
    const objects = (await local(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "objects"])).out.trim()
    if (objects) {
      mkdirSync(join(dir, "objects", "info"), { recursive: true })
      writeFileSync(join(dir, "objects", "info", "alternates"), `${objects}\n`)
    }
    return await use(run)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A remote a push may reach with the person's keys: on the network, never a program or a folder of this computer. */
export const isNetworkUrl = (url: string) => /^(https?|ssh|git):\/\/[^-\s]/i.test(url) || (/^([\w.+-]+@)?[A-Za-z0-9][\w.-]+:[^:\\]/.test(url) && !/::|:\/\//.test(url))

/** A remote's repository as gh names it ("[host/]owner/name"); undefined when the address has no such shape. */
export function ghRepo(url: string): string | undefined {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|(?:[^@/\s]+@)?)([A-Za-z0-9][\w.-]*)(?::\d+(?=\/))?[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url)
  if (!m) return undefined
  const [, host, owner, name] = m
  return host === "github.com" ? `${owner}/${name}` : `${host}/${owner}/${name}`
}

// What a confined agent (below Full access) may read and write: one set of rules (confinement), which each engine
// writes in its own syntax. Writes: the project folder (at "workspace"), the agent's own folder and what the engine adds
// (tmp, toolchain caches, its CLI state). Reads: the person's home folder is closed except the project, the agent's
// folder, the chat's attachments and the tools a shell needs; Zorel's data folder and the credential folders under home
// (SECRET_PATHS) stay closed even when the project contains them (a project opened at ~ or /Users).
// The narrowest rule wins: a folder opened inside a closed one is open, a secret inside an open project stays closed.
//
// What this covers and what it does not, honestly:
// - Covered: ACP agents (Seatbelt on macOS, bubblewrap on Linux) for their whole process; Claude Code's sandboxed shell
//   (its `filesystem` settings) and its Read/Glob/Grep/Edit tools (policy.ts, by real path).
// - Codex: only its writes follow these rules (writable_roots). On Linux with bubblewrap Zorel's data
//   folder is hidden from it (bwrap.ts dataFence); no other read is narrowed: a Codex agent can read the home folder,
//   including ~/.ssh, like any process of the person's.
// - Outside the home folder nothing is closed: a project on another disk (/Volumes/x), in /opt or /srv, and shared
//   folders such as /Users/Shared stay readable to every agent; so do /etc and the rest of the system, which the shell's
//   own tools need. "Can't read another project" holds only for projects inside the home folder.
// - Windows has no such sandbox: there, below Full access, ACP turns are refused and Claude runs without one.
import { mkdirSync, readFileSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import type { Access } from "@zorel/contracts"

/** The folders of a turn that are Zorel's to name: its data, the agent's own folder, this chat's attachments. */
export interface Reach {
  readonly dataDir: string
  /** The agent's own folder (under `dataDir`): scratch files that don't belong in the project. */
  readonly workDir: string
  /** The chat's attachments (under `dataDir`). */
  readonly filesDir: string
}

/** The folders of a turn: the agent's own (one per agent, kept between chats and projects; a chat with no agent has its own). */
export const reachOf = (dataDir: string, chatId: string, agentId: string | undefined): Reach => ({
  dataDir,
  workDir: join(dataDir, "agent-work", agentId ?? `chat-${chatId}`),
  filesDir: join(dataDir, "attachments", chatId)
})

/** Makes the agent's own folder before the engine starts (bubblewrap binds only folders that exist). */
export const ensureReach = (reach: Reach) => mkdirSync(reach.workDir, { recursive: true })

// Toolchain caches, by name: each tool's own folder and not the whole ~/.cache or ~/Library/Caches, which also hold
// other apps' caches (browsers' among them). A tool missing here can't read or write its cache when confined (its
// error says "Operation not permitted" and the agent can ask for Full access); add it here when one is common.
export const CACHE_PATHS = [
  ".cache/pip", ".cache/uv", ".cache/pypoetry", ".cache/go-build", ".cache/node-gyp", ".cache/yarn", ".cache/pnpm",
  ".cache/ms-playwright", ".cache/prisma", ".cache/deno", ".cache/bun", ".cache/typescript", ".cache/pre-commit", ".cache/huggingface",
  "Library/Caches/pip", "Library/Caches/uv", "Library/Caches/pypoetry", "Library/Caches/go-build", "Library/Caches/node-gyp",
  "Library/Caches/Yarn", "Library/Caches/pnpm", "Library/Caches/ms-playwright", "Library/Caches/deno", "Library/Caches/typescript", "Library/Caches/Homebrew"
]

// Home-relative folders and files that toolchains and git need to read: runtimes, package stores, caches, the git identity.
// Never a credential (fs-scope.test.ts fails if one is added): not ~/.ssh, ~/.aws, ~/.config (only its git part), ~/.npmrc.
export const TOOL_PATHS = [
  ".bun", ".cargo", ".rustup", ".nvm", ".volta", ".fnm", ".asdf", ".pyenv", ".rbenv", ".sdkman", ".deno", ".npm", ".yarn",
  ".local/bin", ".local/lib", ".local/share/pnpm", "go", ".gitconfig", ".config/git", ...CACHE_PATHS
]

// Home-relative credentials and app data that stay closed (reads and writes) even inside an open project. Something an
// engine names on purpose inside one (its CLI state, ~/.config/git) is opened again, being narrower.
export const SECRET_PATHS = [
  ".ssh", ".aws", ".gnupg", ".config", ".kube", ".docker", ".azure", ".netrc", ".npmrc", ".pypirc", ".git-credentials",
  ".password-store", ".gem/credentials", ".claude", ".claude.json", ".codex", "Library/Keychains", "Library/Cookies", "Library/Application Support"
]

/** The real path (symlinks resolved, /var → /private/var); a path not there yet resolves through its nearest existing parent. */
export function real(p: string): string {
  const abs = resolve(p)
  try {
    return realpathSync.native(abs) // .native: on Windows it also expands short names (RUNNER~1)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code !== "ENOENT" && code !== "ENOTDIR") console.warn(`[fs-scope] can't resolve ${abs}:`, (e as Error).message)
    const parent = dirname(abs)
    return parent === abs ? abs : join(real(parent), basename(abs))
  }
}

/** Whether `path` is `root` or inside it (both absolute). */
export const within = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))
}

/** Whether a path inside a project is git's own: Zorel writes there only through git. */
export const inDotGit = (path: string) => path.split(/[\\/]/).some((s) => /^(\.git|git~1)$/i.test(s.trim().replace(/[. ]+$/, "") || s))

// A git worktree keeps its index and refs in the main repository's .git: commits there need it writable. cwd/.git is
// a file the agent itself can write, so its "gitdir:" is believed only for a real worktree: <repo>/.git/worktrees/<name>
// whose own gitdir file (outside cwd, out of the agent's reach) points back at this .git. A .git folder (a normal repo)
// or none at all: nothing to add.
export function gitCommonDir(cwd: string): string | undefined {
  const dotGit = join(cwd, ".git")
  const text = readText(dotGit)
  const m = text && /^gitdir:\s*(.+)$/m.exec(text.trim())
  if (!m) return undefined
  const gitdir = real(resolve(cwd, m[1]!.trim()))
  const common = dirname(dirname(gitdir))
  if (basename(dirname(gitdir)) !== "worktrees" || basename(common) !== ".git") return undefined
  const back = readText(join(gitdir, "gitdir"))
  return back !== undefined && real(back.trim()) === real(dotGit) ? common : undefined
}
// A file's text; undefined when it isn't there or is a folder (expected), logged when reading it failed otherwise.
function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8")
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code !== "ENOENT" && code !== "EISDIR" && code !== "ENOTDIR") console.warn(`[fs-scope] can't read ${file}:`, (e as Error).message)
    return undefined
  }
}

/** One rule: `hide` closes reads and writes, `read` opens reads only, `write` opens both. */
export interface Rule {
  readonly path: string
  readonly mode: "hide" | "read" | "write"
}

export interface Confinement {
  readonly read: { readonly deny: string[]; readonly allow: string[] }
  readonly write: string[]
  /** Every rule, a folder before what lies inside it: applied in this order, the narrowest wins (Seatbelt, bubblewrap). */
  readonly rules: Rule[]
}

export interface ConfinementOptions {
  readonly cwd: string
  readonly reach: Reach
  readonly access: Access
  /** More folders to read (the CLI's own folder); relative ones are under home. */
  readonly read?: ReadonlyArray<string>
  /** More folders to write (tmp, caches, the CLI's state); relative ones are under home. */
  readonly write?: ReadonlyArray<string>
  readonly home?: string
}

// Same path named twice: closed beats open, write beats read.
const RANK = { read: 0, write: 1, hide: 2 } as const

/** The rules of a confined turn, every path real. */
export function confinement(o: ConfinementOptions): Confinement {
  const home = real(o.home ?? homedir())
  const under = (p: string) => real(resolve(home, p)) // an absolute folder stays as is
  const cwd = real(o.cwd)
  const common = o.access === "workspace" ? gitCommonDir(cwd) : undefined
  const write = [real(o.reach.workDir), ...(o.access === "workspace" ? [cwd] : []), ...(common ? [common] : []), ...(o.write ?? []).map(under)]
  const read = [cwd, real(o.reach.filesDir), ...TOOL_PATHS.map(under), ...(o.read ?? []).map(under)]
  const secrets = [real(o.reach.dataDir), ...SECRET_PATHS.map(under)]
  // The home is closed unless the project holds it (a project at ~ or /Users): closing it there would shut the project
  // itself, the narrower rule. A wider folder opened for other reasons (tmp, when the home sits in it) doesn't count.
  const hide = [...(within(cwd, home) ? [] : [home]), ...secrets]
  const byPath = new Map<string, Rule["mode"]>()
  const add = (mode: Rule["mode"]) => (path: string) => {
    const had = byPath.get(path)
    if (had === undefined || RANK[mode] > RANK[had]) byPath.set(path, mode)
  }
  read.forEach(add("read"))
  write.forEach(add("write"))
  hide.forEach(add("hide"))
  const rules = [...byPath].map(([path, mode]) => ({ path, mode })).sort((a, b) => a.path.length - b.path.length)
  const of = (...modes: Rule["mode"][]) => rules.filter((r) => modes.includes(r.mode)).map((r) => r.path)
  return { read: { deny: of("hide"), allow: of("read", "write") }, write: of("write"), rules }
}

/** The narrowest rule over `path` (a real path); undefined: no rule names it (outside home, open to read). */
export const ruleFor = (rules: ReadonlyArray<Rule>, path: string): Rule | undefined => rules.filter((r) => within(r.path, path)).at(-1)

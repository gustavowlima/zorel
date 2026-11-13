// A new project from a git repository: cloned into the folder the person chose (or ~/<repository name>), then that
// folder becomes the project's. What a URL may reach is limited, because the clone runs on the machine Zorel runs on:
// on a team server only https to public addresses (no file://, ext::, ssh with the server's keys, nor the server's
// own network or the cloud's metadata address); on this computer https and ssh too (your own keys). Never a password
// in the URL (it would stay in .git/config), and never a credential prompt (the clone fails instead of hanging).
import { lookup } from "node:dns/promises"
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve, sep } from "node:path"
import { folderName } from "./computer.ts"
import { which } from "./cli/index.ts"

const CLONE_MS = 10 * 60_000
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
async function publicHost(url: string): Promise<string | null> {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "")
  // ponytail: checked when asked, git resolves again (DNS rebinding could slip by); a git proxy would close it.
  const found = await lookup(host, { all: true }).catch(() => [])
  if (!found.length) return "That repository's host wasn't found."
  return found.some((a) => isInternal(a.address)) ? "That address is on the server's own network; only public repositories can be cloned from here." : null
}

/** Where the clone goes: the folder asked for (~ is the home), else ~/<repository name>. */
export function cloneTarget(path: string | null | undefined, url: string, home = homedir()): string {
  const raw = path?.trim() || `~/${repoName(url)}`
  return resolve(raw === "~" ? home : raw.startsWith("~/") ? join(home, raw.slice(2)) : raw)
}

/** Why the clone can't go into `dest`, or null: its parent must exist, it must be new or empty, never home or data. */
export function targetProblem(dest: string, dataDir: string, home = homedir()): string | null {
  if (!isAbsolute(dest)) return "The folder must be a full path."
  const parent = dirname(dest)
  if (!existsSync(parent) || !statSync(parent).isDirectory()) return `${parent} doesn't exist.`
  const real = join(realpathSync(parent), dest.slice(parent.length + 1))
  const data = existsSync(dataDir) ? realpathSync(dataDir) : resolve(dataDir)
  if (real === sep || real === realpathSync(home) || real === data || real.startsWith(data + sep) || data.startsWith(real + sep)) return "That folder can't hold a project."
  if (existsSync(real) && (!statSync(real).isDirectory() || readdirSync(real).length > 0)) return `${real} already exists and isn't empty: choose another folder.`
  return null
}

/** Clones `url` into `dest` after the checks above; the cloned folder, or why it failed. */
export async function cloneRepo(url: string, dest: string, opts: { server: boolean; dataDir: string }): Promise<{ path: string } | { error: string }> {
  const bad = repoProblem(url, opts.server) ?? targetProblem(dest, opts.dataDir) ?? (opts.server ? await publicHost(url.trim()) : null)
  if (bad) return { error: bad }
  return gitClone(url.trim(), dest, opts.server ? "https" : "https:ssh")
}

/** git clone with only `protocols` allowed (git's GIT_ALLOW_PROTOCOL) and no prompts; a failed one leaves nothing. */
export async function gitClone(url: string, dest: string, protocols: string): Promise<{ path: string } | { error: string }> {
  const git = which("git")
  if (!git) return { error: "git isn't installed on this machine." }
  const existed = existsSync(dest)
  if (!existed) mkdirSync(dest)
  const p = Bun.spawn([git, "clone", "--", url, dest], {
    stdout: "ignore",
    stderr: "pipe",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: protocols, GIT_SSH_COMMAND: "ssh -o BatchMode=yes" },
    timeout: CLONE_MS
  })
  const code = await p.exited
  if (code === 0) return { path: realpathSync(dest) }
  const why = (await new Response(p.stderr).text()).trim().split("\n").filter(Boolean).at(-1) ?? "git clone failed"
  if (existed) for (const f of readdirSync(dest)) rmSync(join(dest, f), { recursive: true, force: true })
  else rmSync(dest, { recursive: true, force: true })
  return { error: why.replace(/^fatal:\s*/, "") }
}

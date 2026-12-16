// bubblewrap, the Linux sandbox: whether it works here, and a process's command line inside it. Being installed isn't
// enough: a container or a kernel that refuses user namespaces has the program and not the sandbox, so it is tried.
import { existsSync, statSync } from "node:fs"
import { type Confinement, confinement, type ConfinementOptions, real, type Rule, within } from "./fs-scope.ts"

const BASE = ["--dev", "/dev", "--unshare-pid", "--proc", "/proc"]
/** The smallest sandbox there is: what is tried to know whether one starts (here, and by the setup on a new server). */
export const PROBE = ["--ro-bind", "/", "/", ...BASE, "--unshare-net", "--", "/bin/true"]
let working: string | undefined
let warned = false
/** bwrap's path when a sandbox really starts here (what Claude Code's and Codex's own need too: a network of its own). */
export function bwrapPath(which: (bin: string) => string | null = Bun.which, platform: string = process.platform): string | undefined {
  const path = platform === "linux" ? which("bwrap") : null
  if (!path || path === working) return path ?? undefined
  const tried = Bun.spawnSync([path, ...PROBE], { stdout: "ignore", stderr: "pipe" })
  if (tried.exitCode === 0) {
    working = path // only a yes is kept: once fixed, the next try finds it
    return path
  }
  if (!warned) console.warn(`[bwrap] installed, but it can't start a sandbox here: ${tried.stderr.toString().trim().slice(0, 300)}`)
  warned = true
  return undefined
}

// bubblewrap: everything read-only, devices and /proc as usual, then the rules in the same order (mounts apply in
// order, a later one over an earlier): a hidden folder behind an empty tmpfs (a hidden file behind /dev/null), an open
// one bound back read-only or writable. Only what exists can be mounted. Network and process starts stay open, as on
// macOS. Exits with Zorel (--die-with-parent).
const isDir = (p: string) => statSync(p).isDirectory()
const BWRAP: Record<Rule["mode"], (p: string) => string[]> = {
  hide: (p) => (isDir(p) ? ["--tmpfs", p] : ["--ro-bind", "/dev/null", p]),
  read: (p) => ["--ro-bind", p, p],
  write: (p) => ["--bind", p, p]
}
export const bwrapArgs = (bwrap: string, box: Pick<Confinement, "rules">, root: "--ro-bind" | "--bind" = "--ro-bind") => [
  // --unshare-pid: the agent's /proc shows its own processes only, never the server's (its environment, its memory).
  bwrap, root, "/", "/", ...BASE,
  ...box.rules.filter((r) => existsSync(r.path)).flatMap((r) => BWRAP[r.mode](r.path)),
  "--die-with-parent", "--"
]

/**
 * Codex's process behind a fence that only hides Zorel's data folder (the vault, the database, other accounts), except
 * this turn's own folders in it and the account's CODEX_HOME. Everything else is left to Codex's own sandbox, which
 * runs inside. Undefined where there is no fence (no bubblewrap, another system).
 */
export function dataFence(o: ConfinementOptions & { readonly codexHome: string }, bwrap: string | null = bwrapPath() ?? null): string[] | undefined {
  if (!bwrap) return undefined
  const data = real(o.reach.dataDir)
  const box = confinement({ ...o, write: [o.codexHome] })
  return bwrapArgs(bwrap, { rules: box.rules.filter((r) => within(data, r.path)) }, "--bind")
}

// Native tool policy (ARCHITECTURE §9.2): what an agent may do without asking, by access level.
//   workspace: read anywhere in the folder, edit inside it, run commands that aren't destructive or online
//   ask:       read only; every edit and command waits for the person
//   full:      everything
import { type Access, normalizeAccessHost } from "@zorel/contracts"
import { relative, resolve } from "node:path"
import { inDotGit, real, within as under } from "#server/engines/fs-scope.ts"
import type { NativeApproval } from "#server/engines/session.ts"

type Decision = "allow" | "ask"

// Commands that destroy, publish or reach the network always ask in workspace mode (also called by path or quoted:
// /usr/bin/curl, "curl"). A heuristic: the OS sandbox is the boundary (claude-sdk.ts); without one, see SAFE below.
const RISKY = /(^|[\s;&|(/"'])(sudo|rm\s+-[a-z]*[rf]|git\s+(push|reset\s+--hard|clean|checkout\s+--|rebase)|npm\s+publish|bun\s+publish|curl|wget|ssh|scp|rsync|nc|chmod\s+-R|chown|mkfs|dd\s|kill|pkill|shutdown|reboot)\b/

// By real path: a symlink in the folder that points out of it is out (`ln -s ~/.ssh x` then `x/id_rsa`), and so is `..`.
// A path not there yet (a file to write) is judged by its nearest existing parent.
export const inside = (cwd: string, path: string) => under(real(cwd), real(resolve(cwd, path)))
// In the folder, or in one of the others the agent owns (its own folder), and not in a closed folder (`hidden`: Zorel's
// data, credentials; fs-scope.ts) narrower than the open one that holds it: the narrowest wins, as in the sandboxes.
const within = (cwd: string, also: ReadonlyArray<string>, path: string, hidden: ReadonlyArray<string>) => {
  const p = real(resolve(cwd, path))
  const deepest = (roots: ReadonlyArray<string>) => Math.max(-1, ...roots.map(real).filter((r) => under(r, p)).map((r) => r.length))
  const open = deepest([cwd, ...also])
  return open >= 0 && open > deepest(hidden)
}

// With no OS sandbox under the shell (Windows; Linux without bubblewrap) a pattern can't keep a command inside the
// folder or offline, so only plain read-only commands on paths in the folder run without asking: no shell syntax
// (redirects, pipes, substitutions, quotes, globs), no interpreter, nothing that writes or connects.
const SAFE = /^(ls|pwd|cat|head|tail|wc|grep|rg|tree|stat|git\s+(status|diff|log|show|blame))(\s|$)/
const SHELL_SYNTAX = /[;&|<>`$()\n\r\\'"*?{}[\]~!]/
const readOnly = (cwd: string, command: string) => {
  const c = command.trim()
  if (!SAFE.test(c) || SHELL_SYNTAX.test(c)) return false
  return c.split(/\s+/).slice(c.startsWith("git") ? 2 : 1).filter((a) => !a.startsWith("-")).every((a) => inside(cwd, a))
}

// confined: the shell runs in the OS sandbox (writes only in the folder, no network).
export function decideCommand(access: Access, command: string, cwd: string, confined: boolean): Decision {
  if (access === "full") return "allow"
  if (access === "ask" || RISKY.test(command)) return "ask"
  return confined || readOnly(cwd, command) ? "allow" : "ask"
}

// By its text and by its real path (a link in the folder may lead into .git).
const gitOwn = (cwd: string, path: string) => inDotGit(relative(cwd, resolve(cwd, path))) || inDotGit(relative(real(cwd), real(resolve(cwd, path))))

export function decideEdit(access: Access, cwd: string, path: string, also: ReadonlyArray<string> = [], hidden: ReadonlyArray<string> = []): Decision {
  if (access === "full") return "allow"
  if (access === "ask") return "ask"
  // git's own folder names programs git runs (its config, its hooks): the person says yes to each change there.
  return within(cwd, also, path, hidden) && !gitOwn(cwd, path) ? "allow" : "ask"
}

// No path: the tool works in the folder (Glob and Grep default to cwd).
export function decideRead(access: Access, cwd: string, path: string | undefined, also: ReadonlyArray<string> = [], hidden: ReadonlyArray<string> = []): Decision {
  if (access === "full") return "allow"
  return within(cwd, also, path ?? cwd, hidden) ? "allow" : "ask"
}

// Where a glob pattern reads: its part before the first wildcard, from `base` ("../../.ssh/*" and "/etc/*" leave it).
export const globRoot = (base: string, pattern: string) => {
  const parts = pattern.split(/[\\/]/)
  const wild = parts.findIndex((p) => /[*?[{]/.test(p))
  return resolve(base, parts.slice(0, wild < 0 ? parts.length : wild).join("/") || ".")
}

// What an approval card shows is what runs: the person approves the whole thing or nothing. Zorel's own tools refuse
// an action longer than this (cardText); a native call's card says plainly how much it leaves out.
export const MAX_CARD_TEXT = 12_000
export const cardText = (text: string): string | undefined => (text.length <= MAX_CARD_TEXT ? text : undefined)
export const TOO_LARGE = `Too large to show the user for approval (over ${MAX_CARD_TEXT} characters): split it into smaller steps.`
const clipped = (text: string) => cardText(text) ?? `${text.slice(0, MAX_CARD_TEXT)}\n\n[${text.length - MAX_CARD_TEXT} more characters not shown]`

// A shell command the OS sandbox stopped, read from its output: the network proxy (macOS and Linux) says the host is
// not on the allow list; Seatbelt and bubblewrap say "Operation not permitted" or "Read-only file system" for a file
// outside the folder; Launch Services fails with -10822 when an app can't be opened. Null when nothing says so.
export type SandboxBlock = { readonly kind: "network" | "files" | "apps"; readonly hosts: string[] }
const NETWORK_BLOCK = /host is not on the allow list/i
const FILES_BLOCK = /Operation not permitted|Read-only file system/
const APPS_BLOCK = /-10822\b|kLSServerCommunicationErr|LSOpenURLsWithRole\(\) failed/
// A host in a line such as "deny network-outbound api.example.com:443 (host is not on the allow list)": the sandbox
// allows hosts, not ports, so the port is left out of what is suggested.
const HOST_IN_LINE = /(?:^|[\s(:"'])((?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,63}|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?(?=[\s):,"'.]|$)/gi
export function sandboxBlock(output: string): SandboxBlock | null {
  const lines = output.split(/\r?\n/).filter((l) => NETWORK_BLOCK.test(l))
  if (lines.length) {
    const hosts = new Set<string>()
    for (const line of lines)
      for (const m of line.matchAll(HOST_IN_LINE)) {
        const host = normalizeAccessHost(m[1]!)
        if (host) hosts.add(host)
      }
    return { kind: "network", hosts: [...hosts] }
  }
  if (APPS_BLOCK.test(output)) return { kind: "apps", hosts: [] }
  if (FILES_BLOCK.test(output)) return { kind: "files", hosts: [] }
  return null
}

// The orientation the model gets right after such a command (a PostToolUse hook adds it; the output itself is left as
// it is). Prompts are in English; the model answers in the writer's language.
export const sandboxNoticeText = (block: SandboxBlock): string => {
  const cause = block.kind === "network" ? `the sandbox refused the network${block.hosts.length ? ` to ${block.hosts.join(", ")}` : ""}` : block.kind === "files" ? "the sandbox refused a file outside the folder" : "the sandbox refused to open an app"
  const fix = block.kind === "network" ? `zorel_request_access with what "hosts" and hosts ${JSON.stringify(block.hosts)} for the sites it needs, or what "full" for the whole computer` : `zorel_request_access with what "full" if the command really needs it`
  return `Sandbox notice: ${cause}. The cause is your access level, not the command. Say so in your reply and ask with ${fix}; the person decides on a card.`
}

// The approval card for a native call (summary in English: the interface shows it as written).
export const approvalFor = (kind: NativeApproval["kind"], tool: string, summary: string, args: unknown, cwd: string): NativeApproval => ({
  kind,
  tool,
  summary,
  args: typeof args === "string" ? args : clipped(JSON.stringify(args, null, 2)),
  cwd,
  params: args
})

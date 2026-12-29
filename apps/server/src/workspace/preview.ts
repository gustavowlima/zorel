// Previews (zorel_preview): an agent runs a project's dev server and shows it, for any project. Zorel picks a free
// port, starts the server in a shell of the chat (the Terminal panel shows it and its output), waits until it
// listens, and opens the page in the chat's browser (the Browser panel shows it live; the agent's browser tools read
// it). It runs outside the agent's sandbox, like "Run a script" in the Terminal panel, so what may start without asking is
// narrow (startsAlone); otherwise the person approves the exact command (always-allowed per project and command).
import type { Access } from "@zorel/contracts"
import { Effect, Schedule } from "effect"
import { existsSync, statSync } from "node:fs"
import { relative, resolve, sep } from "node:path"
import { decideCommand } from "#server/engines/policy"
import { Procs, subtree } from "./procs"

export const PREVIEW_TOOL = {
  name: "zorel_preview",
  description:
    "Run the project's dev server and show it: the page opens in this chat's Browser panel, where the user sees it live, and in your browser tools; its output shows in the Terminal panel. script: a package.json script (\"dev\"), run with the project's package manager. command: for other stacks, any command, with {port} where the port goes (\"python manage.py runserver {port}\", \"rails server -p {port}\"). Zorel picks a free port: it is in the PORT variable and in {port}, and Vite and Astro scripts get --port too. folder: a subfolder of the project (a monorepo app, \"apps/site\"). path: the page to open (\"/login\"). Calling it again for the same server reuses it. In a project it usually starts at once; when it needs the user's OK, a card asks them.",
  inputSchema: {
    properties: { script: { type: "string" }, command: { type: "string" }, folder: { type: "string" }, path: { type: "string" } },
    required: []
  },
  writes: true
} as const

/** Whether an agent starts it without asking (owner's decision, 2026-12-25): the project's own site, for a turn of an owner or
 * admin (who alone may approve one), at the project's access level, and nothing in the command that always asks (policy.ts RISKY). */
export const startsAlone = (access: Access, i: { readonly inProject: boolean; readonly role: "owner" | "admin" | "member" | undefined; readonly runs: string; readonly dir: string }): boolean =>
  access === "full" || (i.inProject && (i.role === "owner" || i.role === "admin") && decideCommand(access, i.runs, i.dir, true) === "allow")

const SCRIPT_NAME = /^[\w:.@/-]{1,100}$/
const WAIT_MS = 90_000 // a first build can be slow (installing, compiling)

// A port nothing listens on (the OS picks it), so a preview never collides with a server already running.
export const freePort = (): number => {
  const probe = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } })
  const { port } = probe
  probe.stop(true)
  return port
}

// The folder a preview runs in: the project's, or a subfolder of it (never outside it). A string is the problem.
export function previewFolder(root: string, folder: unknown): { dir: string } | string {
  if (folder === undefined || folder === null || folder === "") return { dir: root }
  if (typeof folder !== "string") return "folder: a path inside the project."
  const dir = resolve(root, folder)
  if (dir !== root && !dir.startsWith(root + sep)) return "folder: a path inside the project."
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return `No folder ${folder} in the project.`
  return { dir }
}

// The line typed into the shell. A script runs with the manager the lockfile names; Vite and Astro don't read PORT,
// so they also get --port (npm passes a script's own arguments after "--"; bun, pnpm and yarn pass them as they are).
// A command gets the port where it says {port}. A string is the problem.
export function previewLine(input: { script?: unknown; command?: unknown }, scripts: ReadonlyArray<{ name: string; command: string }>, manager: string, port: number): { line: string; label: string } | string {
  const script = typeof input.script === "string" ? input.script.trim() : ""
  const command = typeof input.command === "string" ? input.command.trim() : ""
  if (script && command) return "Give script or command, not both."
  if (command) {
    if (command.length > 1000 || /[\r\n]/.test(command)) return "command: one line, up to 1000 characters."
    return { line: command.replaceAll("{port}", String(port)), label: command.split(/\s+/).slice(0, 3).join(" ") }
  }
  if (!script) return scripts.length ? `Give script (one of: ${scripts.map((s) => s.name).join(", ")}) or command.` : "No package.json scripts here: give command, with {port} where the port goes."
  const found = scripts.find((s) => s.name === script)
  if (!found || !SCRIPT_NAME.test(script)) return `No script "${script}". This folder has: ${scripts.map((s) => s.name).join(", ") || "none"}.`
  const flags = /\b(vite|astro)\b/.test(found.command) ? `${manager === "npm" ? " --" : ""} --port ${port} --strictPort` : ""
  return { line: `${manager} run ${script}${flags}`, label: script }
}

// The URL of the page to open: localhost on that port, and a path on it.
export function previewUrl(port: number, path: unknown): string {
  const p = typeof path === "string" && path.trim() ? path.trim() : "/"
  return `http://localhost:${port}${p.startsWith("/") ? p : `/${p}`}`
}

// The ports what a shell started listens on now.
export const portsOf = (shellPid: number): Effect.Effect<number[], never, Procs> =>
  Effect.gen(function* () {
    const { list, listeners } = yield* Procs
    const ports = yield* listeners
    if (!ports.size) return []
    const mine = new Set(subtree(yield* list, shellPid))
    return [...ports].filter(([pid]) => mine.has(pid)).flatMap(([, open]) => open)
  })

// Waits until something started from the shell listens on a TCP port: the one it was given if it took it, else the
// first one it opened (a server that ignores PORT). Undefined when the shell ended first or the time ran out.
export const waitForPort = (shellPid: number, given: number, ended: () => boolean, ms = WAIT_MS): Effect.Effect<number | undefined, never, Procs> =>
  Effect.gen(function* () {
    if (ended()) return "ended" as const
    const open = yield* portsOf(shellPid)
    return open.includes(given) ? given : open.sort((a, b) => a - b)[0]
  }).pipe(
    Effect.repeat({ schedule: Schedule.spaced("500 millis"), until: (port) => port !== undefined }),
    Effect.timeoutOption(ms),
    Effect.map((o) => (o._tag === "Some" && typeof o.value === "number" ? o.value : undefined))
  )

// The end of a shell's output, as text without terminal colours: what the agent reads when the server didn't come up.
export function outputTail(bytes: Uint8Array, max = 2000): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences are what is being removed
  const text = new TextDecoder().decode(bytes).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "")
  return text.slice(-max).trim()
}

// How a preview is named for reuse and for "Allow always": the project (or chat), the folder inside it, the command.
export const previewKey = (scope: string, root: string, dir: string, label: string) => `preview:${scope}:${relative(root, dir) || "."}:${label}`

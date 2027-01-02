// Shells for the chat's Terminal panel. Each is a session: a login shell in a pseudo-terminal (Bun's PTY), started
// in the folder the chat's agents work in, that outlives its socket. Closing the panel or reloading the page only
// detaches it; attaching again replays the last output (a ring of SCROLLBACK bytes) and goes on live. The shell
// ends when the tab closes ({"t":"k"}), when the server stops, or exits by itself (the session then stays, ended, with
// its output). `Terminals` holds them, one per server.
//
// GET /api/terminals?chat=…[&session=…|&run=script]&cols=&rows= upgrades to a WebSocket. Up: JSON frames — input
// {"t":"i","d":"…"}, size {"t":"r","c":cols,"r":rows}, kill {"t":"k"}. Down: first {"t":"s","id":…} (text), then
// the shell's output as bytes; an ended shell closes the socket with code 4000. Local only (LocalOnly checks Host
// and Origin before the upgrade).
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { TerminalFrame, type TerminalMessage } from "@zorel/contracts/terminal"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Socket } from "effect/socket"
import { closeWhenEnded } from "#server/server-mode/live-sessions"
import { Store } from "#server/db"
import { scopedRun } from "#server/lib/scoped-run"
import { Workspace } from "./workspace"
import { projectFor } from "#server/memory/chat"
import { type Proc, Procs, subtree } from "./procs"
import { which } from "#server/cli/index"

const MAX_TERMINALS = 12 // live shells at once, across chats
const SCROLLBACK = 256 * 1024 // output kept for a reattach
const size = (n: unknown, max: number) => (typeof n === "number" && Number.isInteger(n) && n >= 2 && n <= max ? n : undefined) // cols/rows in the URL

// One frame from the browser (the contract's shape), or undefined when it isn't one of ours.
const decodeFrame = Schema.decodeUnknownOption(Schema.fromJsonString(TerminalFrame))
export const parseFrame = (raw: string): TerminalFrame | undefined => Option.getOrUndefined(decodeFrame(raw))

// The last `max` bytes written, in order.
export class Ring {
  private chunks: Uint8Array[] = []
  private bytes = 0
  constructor(private readonly max: number) {}
  push(chunk: Uint8Array) {
    this.chunks.push(chunk)
    this.bytes += chunk.length
    // Only what the rest makes up for: a small chunk after a huge one must not take the whole tail with it.
    while (this.bytes - this.chunks[0]!.length >= this.max) this.bytes -= this.chunks.shift()!.length
  }
  read(): Uint8Array {
    const out = new Uint8Array(this.bytes)
    let at = 0
    for (const c of this.chunks) {
      out.set(c, at)
      at += c.length
    }
    return out.length > this.max ? out.subarray(out.length - this.max) : out
  }
}

interface Session {
  readonly id: string
  readonly chatId: string
  readonly n: number // "Shell n" in its chat
  readonly label: string | null // the project script it runs ("dev"), or null for a plain shell
  readonly proc: Bun.Subprocess
  readonly output: Ring
  ended: boolean
  send?: ((chunk: Uint8Array) => void) | undefined // the attached socket, if any
  close?: (() => void) | undefined
}

// Whether the shell has something running in it (a child process), so closing it should ask first; from a read of
// the process table (procs.ts, the three systems). Without one, not busy.
const busy = (s: Session, procs: ReadonlyArray<Proc> | undefined) => !s.ended && !!procs?.some((p) => p.ppid === s.proc.pid)

// ---------- project scripts: package.json "scripts", run with the package manager its lockfile names ----------

const SCRIPT_NAME = /^[\w:.@/-]{1,100}$/ // safe to type into a shell unquoted
export const managerOf = (cwd: string) =>
  existsSync(join(cwd, "bun.lock")) || existsSync(join(cwd, "bun.lockb"))
    ? "bun"
    : existsSync(join(cwd, "pnpm-lock.yaml"))
      ? "pnpm"
      : existsSync(join(cwd, "yarn.lock"))
        ? "yarn"
        : "npm"

// The scripts of the folder's package.json (none when there is none, or it doesn't parse).
export function scriptsOf(cwd: string): Array<{ name: string; command: string }> {
  try {
    const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }
    return Object.entries(pkg.scripts ?? {}).flatMap(([name, command]) => (typeof command === "string" && SCRIPT_NAME.test(name) ? [{ name, command }] : []))
  } catch {
    return []
  }
}

// The line typed into a new shell to run one of those scripts, or undefined when it isn't one of them.
export const runLine = (cwd: string, name: string) => (scriptsOf(cwd).some((s) => s.name === name) ? `${managerOf(cwd)} run ${name}\r` : undefined)

// The person's shell, as a login shell: PowerShell on Windows (pwsh when installed), $SHELL elsewhere, else zsh or bash.
export function shellCommand(platform = process.platform, env = process.env): string[] {
  if (platform === "win32") return [which("pwsh") ? "pwsh.exe" : "powershell.exe", "-NoLogo"]
  return [env.SHELL || (existsSync("/bin/zsh") ? "/bin/zsh" : "/bin/bash"), "-l"]
}

// What zsh and fish print each time they start to read a line. What is typed before it may go to the person's own startup
// files: Oh My Zsh asks "Would you like to update? [Y/n]", and took the first letter of the command as the answer.
const READS_NOW = "\x1b[?2004h"
const SAYS_SO = /(^|\/)(zsh|fish)$/
const TYPE_ANYWAY = 5_000 // ms: for a shell told not to print it
const ASKS = /([^[]\?[^\n]*|:\s*)$/ // its last line has a question (not the "?" of an escape code) or ends in ":" (a password's): the person's to answer

interface Opening {
  readonly chatId: string
  readonly cwd: string
  readonly cols: number
  readonly rows: number
  readonly run?: { readonly name: string; readonly line: string } | undefined // typed into it once it is up
  readonly env?: Record<string, string> | undefined
}

const makeTerminals = Effect.gen(function* () {
  const sessions = new Map<string, Session>()
  const all = () => [...sessions.values()]

  /** A new shell, or undefined when they are at their limit. The server opens some itself (an agent's preview,
   * preview.ts): they show in the Terminal panel like one the person opened, with their output and their tab.
   * Bun's own spawn: Effect's processes have no pseudo-terminal. */
  const open = ({ chatId, cwd, cols, rows, run, env }: Opening): Session | undefined => {
    if (all().filter((s) => !s.ended).length >= MAX_TERMINALS) return undefined
    const n = Math.max(0, ...all().filter((s) => s.chatId === chatId).map((s) => s.n)) + 1
    const output = new Ring(SCROLLBACK)
    let session: Session | undefined
    const printed = () => new TextDecoder().decode(output.read())
    let type = run && (() => {
      type = undefined
      if (!s.ended) proc.terminal?.write(run.line)
    })
    const command = shellCommand()
    const proc = Bun.spawn(command, {
      cwd,
      env: { ...process.env, ...env, TERM: "xterm-256color", COLORTERM: "truecolor" },
      terminal: {
        cols,
        rows,
        data: (_t, data) => {
          const chunk = new Uint8Array(data)
          output.push(chunk)
          if (type && printed().includes(READS_NOW)) type()
          session?.send?.(chunk)
        }
      },
      onExit: () => {
        if (!session) return
        session.ended = true
        session.close?.()
      }
    })
    const s: Session = { id: crypto.randomUUID(), chatId, n, label: run?.name ?? null, proc, output, ended: false }
    session = s
    if (SAYS_SO.test(command[0]!)) setTimeout(() => !ASKS.test(printed()) && type?.(), TYPE_ANYWAY)
    else type?.() // it reads it once it is up
    sessions.set(s.id, s)
    return s
  }

  /** Closing a tab: the shell ends and the session is forgotten. */
  const close = (id: string) => {
    const s = sessions.get(id)
    if (!s) return
    if (!s.ended) {
      s.ended = true
      s.proc.kill()
    }
    s.proc.terminal?.close()
    s.close?.()
    sessions.delete(id)
  }
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const s of all()) close(s.id)
    })
  )

  return {
    open,
    get: (id: string) => sessions.get(id),
    close,
    /** A chat's shells, ended ones too. */
    of: (chatId: string, procs?: ReadonlyArray<Proc>) =>
      all()
        .filter((s) => s.chatId === chatId)
        .map((s) => ({ id: s.id, n: s.n, label: s.label, ended: s.ended, busy: busy(s, procs) })),
    /** Every shell still running, across chats (Settings › Processes). */
    live: (procs?: ReadonlyArray<Proc>) =>
      all()
        .filter((s) => !s.ended)
        .map((s) => ({ id: s.id, pid: s.proc.pid, chatId: s.chatId, n: s.n, label: s.label, busy: busy(s, procs) }))
  }
})

export class Terminals extends Context.Service<Terminals, Effect.Success<typeof makeTerminals>>()("Terminals") {
  static readonly layer = Layer.effect(Terminals, makeTerminals)
}

export const TerminalSocket = HttpRouter.add(
  "GET",
  "/api/terminals",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const q = new URL(req.url, "http://x").searchParams
    const store = yield* Store
    const workspace = yield* Workspace
    const terminals = yield* Terminals
    const chat = yield* store.chat(q.get("chat") ?? "")
    if (!chat) return HttpServerResponse.jsonUnsafe({ error: "chat_not_found" }, { status: 404 })
    const wanted = q.get("session")
    let s = wanted ? terminals.get(wanted) : undefined
    if (wanted && (!s || s.chatId !== chat.id)) return HttpServerResponse.jsonUnsafe({ error: "terminal_not_found" }, { status: 404 })
    if (!s) {
      const project = projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined)
      // `agent`: a shell in that agent's worktree of this channel (spec 030 "Abrir no Terminal"); only its own copies.
      const agent = q.get("agent")
      const wt = agent ? chat.agentWorktrees[agent] : undefined
      if (agent && !wt) return HttpServerResponse.jsonUnsafe({ error: "worktree_not_found" }, { status: 404 })
      const cwd = wt?.path ?? workspace.cwdOf(chat.id, project)
      if (!wt && !project?.path) mkdirSync(cwd, { recursive: true }) // the chat's own folder is made by its first turn, which may not have come
      const script = q.get("run")
      const line = script ? runLine(cwd, script) : undefined
      if (script && !line) return HttpServerResponse.jsonUnsafe({ error: "script_not_found" }, { status: 404 })
      s = terminals.open({ chatId: chat.id, cwd, cols: size(Number(q.get("cols")), 1000) ?? 80, rows: size(Number(q.get("rows")), 500) ?? 24, run: script && line ? { name: script, line } : undefined })
      if (!s) return HttpServerResponse.jsonUnsafe({ error: "too_many_terminals" }, { status: 429 })
    }
    const session = s

    const socket = yield* req.upgrade
    const { write } = yield* socket.writer
    const reader = yield* socket.reader
    const run = yield* scopedRun
    // One socket per session: a newer attach takes over from an older one.
    session.close?.()
    const bye = () => run(write(new Socket.CloseEvent(4000, "ended")))
    session.send = (chunk) => run(write(chunk))
    session.close = bye
    yield* write(JSON.stringify({ t: "s", id: session.id, n: session.n } satisfies TerminalMessage))
    const replay = session.output.read()
    if (replay.length) yield* write(replay)
    if (session.ended) bye()

    const decoder = new TextDecoder()
    yield* Effect.forever(
      Effect.flatMap(reader.pull, (chunks) =>
        Effect.sync(() => {
          for (const chunk of chunks) {
            const f = parseFrame(typeof chunk === "string" ? chunk : decoder.decode(chunk))
            if (f?.t === "i" && !session.ended) session.proc.terminal?.write(f.d)
            else if (f?.t === "r" && !session.ended) session.proc.terminal?.resize(f.c, f.r)
            else if (f?.t === "k") terminals.close(session.id)
          }
        })
      )
    ).pipe(
      Effect.ignore,
      // Its device removed, its session over or its access changed: closed with the code (live-sessions.ts).
      Effect.raceFirst(closeWhenEnded(write)),
      // The socket went away: detach (the shell goes on) unless a newer socket already took over.
      Effect.ensuring(
        Effect.sync(() => {
          if (session.close === bye) {
            session.send = undefined
            session.close = undefined
          }
        })
      )
    )
    return HttpServerResponse.empty()
  }).pipe(Effect.scoped, Effect.orDie)
)

// ---------- local servers: processes listening on a TCP port that belong to a chat's folder ----------

export interface LocalServer {
  readonly pid: number
  readonly command: string
  readonly ports: ReadonlyArray<number>
}

// The servers Zorel's own processes started, each with the folder it belongs to: under one of a chat's shells or agent
// sessions (`owned` → that chat's folder), on every system. A process that only happens to run in the folder (the
// person's own dev server, an editor's helper, a VM started from there) isn't the chat's: it showed up as noise.
// One read of the ports and the process table for all folders.
export const serversUnder = Effect.fnUntraced(function* (owned: ReadonlyMap<number, string>, table?: ReadonlyArray<Proc>): Effect.fn.Return<Array<LocalServer & { root: string }>, never, Procs> {
  if (!owned.size) return []
  const { list: processes, listeners } = yield* Procs
  const ports = yield* listeners
  if (!ports.size) return []
  const procs = table ?? (yield* processes)
  const byOwner = new Map<number, string>()
  for (const [pid, root] of owned) for (const d of subtree(procs, pid)) byOwner.set(d, root)
  const out: Array<LocalServer & { root: string }> = []
  for (const [pid, list] of ports) {
    // An agent's CLI or a terminal's shell listening itself (Claude Code keeps a local port of its own) is that
    // session, not a server someone started: only what runs under it counts.
    if (owned.has(pid)) continue
    const root = byOwner.get(pid)
    if (root) out.push({ pid, command: procs.find((p) => p.pid === pid)?.name ?? "?", ports: list, root })
  }
  return out.sort((a, b) => a.ports[0]! - b.ports[0]!)
})

// An agent's own computer (spec 009): an isolated Linux container where it installs, builds and runs anything
// without asking. Podman first (no daemon, rootless, Apache-2.0), Docker when it's the only engine. One container per
// agent and project; the chat's project folder is lent at /projects/<name>; /work is the agent's own, kept between
// turns. The CLI logins stay on this machine: the container only receives commands through these tools. Folder
// checks, container arguments, output clipping and the per-install name prefix derive from third-party code
// (Apache-2.0, see NOTICE).
import { BunServices } from "@effect/platform-bun"
import { Context, Data, Duration, Effect, FileSystem, Layer, Semaphore, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { existsSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join, sep } from "node:path"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { DataDir } from "#server/storage/data-dir"
import { textResult, type ToolDef } from "#server/connectors/tools"

export const IMAGE = "docker.io/library/node:22-bookworm" // the registry spelled out: Podman doesn't guess one
export const PORTS = [3000, 3001, 4173, 5000, 5173, 8000, 8080, 8501, 8888] // dev servers' usual ports
const WORK = "/work"
const PROJECTS = "/projects"
const MAX_OUTPUT = 30_000 // characters of command output handed back to the model
const MAX_FILE = 200_000
const MAX_CLI_OUTPUT = 2_000_000 // what runCli keeps of stdout: a file this long was cut

export type Engine = "podman" | "docker"
interface EngineStatus {
  readonly engine: Engine | null
  readonly problem: string | null // what the person has to do, when no engine works
}

// ---------- the engine ----------

export type Run = { code: number; stdout: string; stderr: string; late?: boolean }
/** Runs the engine's program to its end; never fails: one that isn't there, or went past its time, says so in the answer. */
export type Runner = (bin: string, args: ReadonlyArray<string>, opts?: { readonly stdin?: string; readonly timeout?: Duration.Input; readonly env?: Record<string, string> }) => Effect.Effect<Run>

// Keeps the end of what it is given, up to `max` characters: a command may print for as long as it likes.
const tail = (max: number) => {
  let text = ""
  const add = (more: string) =>
    Effect.sync(() => {
      text = (text + more).slice(-max)
    })
  return { add, text: () => text }
}
export const makeRunner = Effect.map(ChildProcessSpawner.ChildProcessSpawner, (spawner): Runner => (bin, args, opts = {}) =>
  Effect.gen(function* () {
    const [out, err] = [tail(MAX_CLI_OUTPUT), tail(200_000)]
    const command = ChildProcess.make(bin, args, {
      stdin: Stream.encodeText(Stream.make(opts.stdin ?? "")),
      killSignal: "SIGKILL", // a client hung on its engine doesn't hear a polite one
      env: { ...process.env, ...opts.env }
    })
    const code = yield* Effect.gen(function* () {
      const child = yield* spawner.spawn(command)
      const [, , code] = yield* Effect.all([Stream.runForEach(Stream.decodeText(child.stdout), out.add), Stream.runForEach(Stream.decodeText(child.stderr), err.add), child.exitCode], { concurrency: "unbounded" })
      return code as number
    }).pipe(Effect.scoped, opts.timeout === undefined ? Effect.map((code) => code) : (work) => Effect.map(Effect.timeoutOption(work, opts.timeout!), (o) => (o._tag === "Some" ? o.value : undefined)))
    return { code: code ?? -1, stdout: out.text(), stderr: err.text(), ...(code === undefined && { late: true }) }
  }).pipe(Effect.catch((e) => Effect.succeed({ code: -1, stdout: "", stderr: `${e.message} (ENOENT)` }))) // not installed
)

// What an engine's failed `info` means for the person, first match wins.
const PROBLEMS: ReadonlyArray<readonly [RegExp, (engine: Engine) => string]> = [
  [/ENOENT|not found|no such file/i, (e) => (e === "podman" ? "Podman isn't installed: get it from podman.io (on a Mac: brew install podman)." : "Docker isn't installed.")],
  [/no machine|machine.*does not exist|VM does not exist/i, () => "Podman is installed but has no machine yet: run podman machine init (once); Zorel starts it after that."],
  [/podman machine|machine.*(not running|stopped)|cannot connect to podman|unable to connect to podman/i, () => "Podman is installed but its machine didn't start: run podman machine start and look at what it says."],
  [/permission denied[^\n]*docker\.sock/i, () => "Your user can't reach Docker: add yourself to the docker group (sudo usermod -aG docker $USER) and log in again."],
  [/daemon|connect to the docker/i, () => "Docker is installed but not running: open Docker Desktop or start the docker service."]
]
export const problemOf = (engine: Engine, stderr: string) => (PROBLEMS.find(([re]) => re.test(stderr))?.[1] ?? (() => `${engine} didn't answer: ${stderr.trim().split("\n").at(-1) ?? ""}`))(engine)

// Podman whenever it's installed: on a Mac or Windows its machine (the Linux it runs in) is started when it's stopped.
// Docker only when there's no Podman; else the most useful thing to say (Podman's problem when it's installed).
const MACHINE_OFF = /podman machine|machine.*(not running|stopped)|cannot connect to podman|unable to connect to podman|connection refused/i
export const detectEngine = Effect.fn("computer.detectEngine")(function* (run: Runner, platform: string = process.platform): Effect.fn.Return<EngineStatus> {
  const info = run("podman", ["info", "--format", "{{.Host.Arch}}"], { timeout: "20 seconds" })
  let podman = yield* info
  if (podman.code === 0) return { engine: "podman", problem: null }
  if (platform !== "linux" && MACHINE_OFF.test(podman.stderr)) {
    const started = yield* run("podman", ["machine", "start"], { timeout: "3 minutes" })
    if (started.code === 0 || /already running/i.test(started.stderr)) podman = yield* info
    if (podman.code === 0) return { engine: "podman", problem: null }
    return { engine: null, problem: problemOf("podman", `${started.stderr}\n${podman.stderr}`) } // installed: no Docker in its place
  }
  const docker = yield* run("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: "20 seconds" })
  if (docker.code === 0) return { engine: "docker", problem: null }
  // The engine that's there but not working says what to do; with neither, install Podman.
  const missing = (r: Run) => /ENOENT|not found/i.test(r.stderr)
  if (!missing(podman)) return { engine: null, problem: problemOf("podman", podman.stderr) }
  if (!missing(docker)) return { engine: null, problem: problemOf("docker", docker.stderr) }
  return { engine: null, problem: problemOf("podman", podman.stderr) }
})

// ---------- the lent folder ----------

// Why a folder can't be lent, or null: only inside the home folder, never the home itself, hidden folders (~/.ssh…),
// the system's settings (Library, AppData) or Zorel's own data.
export function checkFolder(path: string, opts: { home?: string; dataDir: string }): string | null {
  let real: string
  try {
    real = realpathSync(path)
    if (!statSync(real).isDirectory()) return "That isn't a folder."
  } catch {
    return "That folder doesn't exist."
  }
  const home = realpathSync(opts.home ?? homedir())
  if (!real.startsWith(home + sep)) return "Only folders inside the home folder can be lent."
  const top = real.slice(home.length + 1).split(sep)[0]!
  if (top === "Library" || top.toLowerCase() === "appdata" || top.startsWith(".")) return "That folder holds the system's settings and credentials; it can't be lent."
  const data = existsSync(opts.dataDir) ? realpathSync(opts.dataDir) : opts.dataDir
  if (data === real || data.startsWith(real + sep) || real.startsWith(data + sep)) return "That folder holds Zorel's own data; it can't be lent."
  return null
}
export const folderName = (path: string) => basename(path).toLowerCase().normalize("NFD").replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "") || "project"

// ---------- the container ----------

interface Lent {
  readonly path: string
  readonly readOnly: boolean
}
// Two installs (a test one, another data folder) never share or erase each other's computers.
const installOf = (dataDir: string) => new Bun.CryptoHasher("sha1").update(dataDir).digest("hex").slice(0, 6)
export const containerName = (dataDir: string, agentId: string, projectId: string | null) => `zorel-${installOf(dataDir)}-${agentId.slice(0, 8)}-${(projectId ?? "none").slice(0, 8)}`

// What a container was made with (a label on it): the lent folders and whether each is read-only. A chat at another
// access level or with other folders gets the container made again (its /work stays: it's a folder on this computer).
export const mountOf = (lents: ReadonlyArray<Lent>) => (lents.length ? lents.map((l) => `${l.path}:${l.readOnly ? "ro" : "rw"}`).sort().join(";") : "none")

// Where each lent folder shows inside, /projects/<name>; two folders with the same name get "-2", "-3"…
function mountPoints(lents: ReadonlyArray<Lent>): string[] {
  const used = new Map<string, number>()
  return lents.map((l) => {
    const name = folderName(l.path)
    const n = (used.get(name) ?? 0) + 1
    used.set(name, n)
    return `${PROJECTS}/${n === 1 ? name : `${name}-${n}`}`
  })
}

export function runArgs(o: { engine: Engine; name: string; install: string; agentId: string; work: string; lents: ReadonlyArray<Lent>; platform?: string }): string[] {
  const keepId = o.engine === "podman" && (o.platform ?? process.platform) === "linux" // rootless: files stay the person's
  // The repository's .git stays read-only even in a writable folder: Zorel's own git on this computer reads its config
  // and hooks, so a hook or core.fsmonitor written from the container would run here, outside any sandbox.
  // --mount, not -v: a folder with ":" in its name would split -v's value.
  const bind = (src: string, dst: string, readOnly: boolean) => ["--mount", `type=bind,src=${src},dst=${dst}${readOnly ? ",readonly" : ""}`]
  const points = mountPoints(o.lents)
  const lent = o.lents.flatMap((l, i) => {
    const at = points[i]!
    const git = !l.readOnly && existsSync(join(l.path, ".git")) && statSync(join(l.path, ".git")).isDirectory() ? bind(join(l.path, ".git"), `${at}/.git`, true) : []
    return [...bind(l.path, at, l.readOnly), ...git]
  })
  return [
    "run", "-d", "--name", o.name, "--hostname", "computer",
    "--label", `zorel.install=${o.install}`, "--label", `zorel.agent=${o.agentId}`, "--label", `zorel.mount=${mountOf(o.lents)}`,
    "--init", "--memory", "3g", "--cpus", "2",
    // keep-id as root: the person's own user is root inside (apt works) and owns what it writes in lent folders.
    ...(keepId ? ["--userns=keep-id:uid=0,gid=0"] : []),
    "--security-opt", "no-new-privileges", // nothing inside gains privileges through a setuid program
    "-w", WORK, "-v", `${o.work}:${WORK}`, ...lent,
    ...PORTS.flatMap((p) => ["-p", `127.0.0.1::${p}`]),
    IMAGE, "sleep", "infinity"
  ]
}

// Long output keeps its start and, mostly, its end: errors usually come last.
export function clipOutput(text: string, max = MAX_OUTPUT): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.2)
  return `${text.slice(0, head)}\n[… ${text.length - max} characters cut …]\n${text.slice(text.length - (max - head))}`
}
export function formatRun(r: Run, timeoutSeconds: number): string {
  if (r.late && r.code !== 124) r = { ...r, code: 124 } // stopped from outside (the client hung): the same hint
  const out = Bun.stripANSI(r.stdout).trimEnd() // colors and cursor codes out
  const err = Bun.stripANSI(r.stderr).trimEnd()
  return clipOutput(
    [r.code === 124 ? `Stopped: went past ${timeoutSeconds} s. Start long-running things in the background (nohup … &).` : `exit code ${r.code}`, out && `--- stdout ---\n${out}`, err && `--- stderr ---\n${err}`, !out && !err && "(no output)"]
      .filter(Boolean)
      .join("\n")
  )
}
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
// A path as the agent writes it: absolute, or relative to /work.
const inside = (p: string) => (p.startsWith("/") ? p : `${WORK}/${p}`)

export const COMPUTER_TOOLS: ReadonlyArray<ToolDef> = [
  {
    name: "computer_run",
    description: `Runs a bash command on your own Linux computer (Debian, Node 22; you may install anything with apt or npm, no approval needed). Starts in ${WORK}, your space kept between turns; the chat's project is at ${PROJECTS}/<name>. timeout_seconds: default 120, max 600; start servers in the background (nohup … &) and see their address with computer_ports.`,
    inputSchema: { type: "object", properties: { command: { type: "string" }, timeout_seconds: { type: "integer", minimum: 1, maximum: 600 } }, required: ["command"] }
  },
  { name: "computer_read", description: `Reads a text file on your computer. path: absolute, or relative to ${WORK}.`, inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "computer_write", description: "Writes a whole file on your computer (creating its folders).", inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  {
    name: "computer_edit",
    description: "Replaces an exact stretch of a file on your computer. old_text must appear once (or pass replace_all).",
    inputSchema: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" }, replace_all: { type: "boolean" } }, required: ["path", "old_text", "new_text"] }
  },
  { name: "computer_ports", description: "Lists the addresses on this machine where your computer's servers can be opened (port inside → http://127.0.0.1:port).", inputSchema: { type: "object", properties: {} } }
]
export const COMPUTER_TOOL_NAMES: ReadonlySet<string> = new Set(COMPUTER_TOOLS.map((t) => t.name))
export const WRITING_COMPUTER_TOOLS: ReadonlySet<string> = new Set(["computer_run", "computer_write", "computer_edit"])

interface ComputerCall {
  readonly agentId: string
  readonly projectId: string | null
  readonly lents: ReadonlyArray<Lent> // the chat's project folder and the ones the person lent it, already checked
}

// What the agent's computer is doing, for the person: off (never made), getting its system the first time, being set
// up or started, running, stopped (made, not running), or unavailable (no engine: problem says what to do).
type ComputerPhase = "off" | "pulling" | "starting" | "running" | "stopped" | "unavailable"
export interface ComputerState {
  readonly state: ComputerPhase
  readonly problem: string | null
}

/** What an agent's computer couldn't do, in words for the agent or the person. */
export class ComputerFailed extends Data.TaggedError("ComputerFailed")<{ readonly message: string }> {}
const lastLine = (text: string) => text.trim().split("\n").at(-1)
const AGENT_ID = /^[A-Za-z0-9_-]+$/ // never a path: it names a folder

/** One app run's computers. `runner` is replaced in tests. */
export const makeComputers = (runner: Effect.Effect<Runner, never, ChildProcessSpawner.ChildProcessSpawner> = makeRunner) =>
  Effect.gen(function* () {
    const dataDir = yield* DataDir
    const fs = yield* FileSystem.FileSystem
    const background = yield* Effect.scope
    const exec = yield* runner
    const install = installOf(dataDir)
    const phase = new Map<string, "pulling" | "starting">() // per container, while ensure works on it
    const started = new Set<string>() // containers this run started or used: stopped when Zorel exits
    const locks = new Map<string, Semaphore.Semaphore>()
    const lockOf = (name: string) => locks.get(name) ?? locks.set(name, Semaphore.makeUnsafe(1)).get(name)!
    const failed = (message: string) => new ComputerFailed({ message })
    const disk = <A>(work: Effect.Effect<A, { readonly message: string }>) => Effect.mapError(work, (e) => failed(e.message))

    // Podman reads the person's registry logins (~/.docker/config.json and its credential helpers, which may not even
    // be installed: a pull then fails). The computers only pull public images: Podman gets an empty login file of
    // Zorel's own. Docker keeps its config (Docker Desktop keeps the engine's context there).
    const folder = join(dataDir, "computers")
    const auth = join(folder, "registry-auth.json")
    const emptyLogins = Effect.gen(function* () {
      if (yield* fs.exists(auth)) return
      yield* fs.makeDirectory(folder, { recursive: true })
      yield* fs.writeFileString(auth, "{}")
    }).pipe(Effect.ignore({ log: "Warn" }))
    const run: Runner = (bin, args, opts = {}) => (bin === "podman" ? Effect.andThen(emptyLogins, exec(bin, args, { ...opts, env: { ...opts.env, REGISTRY_AUTH_FILE: auth } })) : exec(bin, args, opts))

    // The engine is found once and kept; looked for again when asked.
    let found: Engine | undefined
    const [known, lookAgain] = yield* Effect.cachedInvalidateWithTTL(Effect.tap(detectEngine(run), (s) => Effect.sync(() => (found = s.engine ?? undefined))), Duration.infinity)
    const status = (fresh = false) => (fresh ? Effect.andThen(lookAgain, known) : known)

    const workOf = (agentId: string, projectId: string | null) => join(folder, agentId, projectId ?? "none", "work")

    // Creates or starts the container; one at a time for each. The first time pulls the image (a few minutes).
    const prepare = Effect.fnUntraced(function* (engine: Engine, name: string, c: ComputerCall) {
      const state = yield* run(engine, ["inspect", "-f", '{{.State.Running}}|{{index .Config.Labels "zorel.mount"}}', name], { timeout: "15 seconds" })
      const [running, mount] = state.stdout.trim().split("|")
      phase.set(name, "starting")
      if (state.code === 0 && mount !== mountOf(c.lents)) {
        // Made for another folder or access level: made again, so "ask" really is read-only.
        yield* run(engine, ["rm", "-f", name], { timeout: "1 minute" })
      } else if (state.code === 0 && running === "true") return
      else if (state.code === 0) {
        const r = yield* run(engine, ["start", name], { timeout: "1 minute" })
        return r.code === 0 ? undefined : yield* failed(`Couldn't start the computer: ${lastLine(r.stderr)}`)
      }
      if ((yield* run(engine, ["image", "inspect", IMAGE], { timeout: "15 seconds" })).code !== 0) {
        phase.set(name, "pulling")
        const pull = yield* run(engine, ["pull", IMAGE], { timeout: "30 minutes" })
        if (pull.code !== 0) return yield* failed(`Couldn't download the computer's system: ${lastLine(pull.stderr)}`)
      }
      const work = workOf(c.agentId, c.projectId)
      yield* disk(fs.makeDirectory(work, { recursive: true }))
      phase.set(name, "starting")
      const r = yield* run(engine, runArgs({ engine, name, install, agentId: c.agentId, work, lents: c.lents }), { timeout: "2 minutes" })
      if (r.code !== 0) return yield* failed(`Couldn't set up the computer: ${lastLine(r.stderr)}`)
      yield* run(engine, ["exec", name, "git", "config", "--global", "--add", "safe.directory", "*"], { timeout: "15 seconds" }) // lent repositories are the person's
    })
    const ensure = (engine: Engine, c: ComputerCall) => {
      const name = containerName(dataDir, c.agentId, c.projectId)
      return prepare(engine, name, c).pipe(
        Effect.ensuring(Effect.sync(() => phase.delete(name))),
        Semaphore.withPermit(lockOf(name)),
        Effect.tap(() => Effect.sync(() => started.add(name))),
        Effect.as(name)
      )
    }

    const inside_ = (engine: Engine, name: string, command: string, timeoutSeconds = 120, stdin?: string) => {
      const t = Math.min(600, Math.max(1, Math.round(timeoutSeconds)))
      // `timeout` runs inside, so the command stops even if the client is killed.
      return run(engine, ["exec", ...(stdin !== undefined ? ["-i"] : []), "-w", WORK, "-e", "TERM=dumb", name, "timeout", "-k", "5", String(t), "bash", "-lc", command], { timeout: `${t + 15} seconds`, ...(stdin !== undefined && { stdin }) })
    }

    // What each tool does on a running computer.
    const handlers: Record<string, (engine: Engine, name: string, args: Record<string, unknown>) => Effect.Effect<CallToolResult>> = {
      computer_run: Effect.fnUntraced(function* (engine, name, args) {
        const t = typeof args.timeout_seconds === "number" ? args.timeout_seconds : 120
        const r = yield* inside_(engine, name, String(args.command ?? ""), t)
        return textResult(formatRun(r, t), r.code !== 0)
      }),
      computer_read: Effect.fnUntraced(function* (engine, name, args) {
        const r = yield* inside_(engine, name, `cat -- ${q(inside(String(args.path ?? "")))}`, 30)
        if (r.code !== 0) return textResult(r.stderr.trim() || "Couldn't read it.", true)
        return textResult(r.stdout.length > MAX_FILE ? `${r.stdout.slice(0, MAX_FILE)}\n[… file cut at ${MAX_FILE} characters]` : r.stdout || "(empty file)")
      }),
      computer_write: Effect.fnUntraced(function* (engine, name, args) {
        const path = inside(String(args.path ?? ""))
        const r = yield* inside_(engine, name, `mkdir -p -- "$(dirname -- ${q(path)})" && cat > ${q(path)}`, 30, String(args.content ?? ""))
        return r.code === 0 ? textResult(`Wrote ${path}.`) : textResult(r.stderr.trim() || "Couldn't write it.", true)
      }),
      computer_edit: Effect.fnUntraced(function* (engine, name, args) {
        const path = inside(String(args.path ?? ""))
        const old = String(args.old_text ?? "")
        if (!old) return textResult("old_text can't be empty. To create or rewrite the file, use computer_write.", true)
        const read = yield* inside_(engine, name, `cat -- ${q(path)}`, 30)
        if (read.code !== 0) return textResult(read.stderr.trim() || "Couldn't read it.", true)
        if (read.stdout.length >= MAX_CLI_OUTPUT) return textResult("The file is too large to edit this way (it would be cut). Use computer_run with sed or a script.", true)
        const count = read.stdout.split(old).length - 1
        if (!count) return textResult("The stretch isn't in the file. Read it again and copy it exactly.", true)
        if (count > 1 && args.replace_all !== true) return textResult(`The stretch appears ${count} times. Include more context or pass replace_all.`, true)
        const next = args.replace_all === true ? read.stdout.split(old).join(String(args.new_text ?? "")) : read.stdout.replace(old, () => String(args.new_text ?? "")) // a function: $& and $$ in the new text stay as written
        const w = yield* inside_(engine, name, `cat > ${q(path)}`, 30, next)
        return w.code === 0 ? textResult(`Edited ${path} (${args.replace_all === true ? count : 1} replacement${count > 1 && args.replace_all === true ? "s" : ""}).`) : textResult(w.stderr.trim(), true)
      }),
      computer_ports: Effect.fnUntraced(function* (engine, name) {
        const r = yield* run(engine, ["port", name], { timeout: "10 seconds" })
        const lines = [...r.stdout.matchAll(/^(\d+)\/tcp -> 127\.0\.0\.1:(\d+)$/gm)].map((m) => `- ${m[1]} → http://127.0.0.1:${m[2]}`)
        return textResult(lines.join("\n") || "No ports published.")
      })
    }

    /** An agent's tool on its computer: what went wrong is an answer too, for the agent to read. */
    const call = Effect.fn("computer.call")(function* (c: ComputerCall, tool: string, args: Record<string, unknown>) {
      const { engine, problem } = yield* status()
      if (!engine) return textResult(`Your computer can't start: ${problem} Tell the user.`, true)
      const handler = handlers[tool]
      if (!handler) return textResult(`Unknown tool: ${tool}`, true)
      return yield* ensure(engine, c).pipe(Effect.flatMap((name) => handler(engine, name, args)), Effect.catchTag("ComputerFailed", (e) => Effect.succeed(textResult(e.message, true))))
    })

    const containersOf = (engine: Engine, agentId: string, all: boolean) =>
      Effect.map(run(engine, ["ps", ...(all ? ["-a"] : []), "-q", "--filter", `label=zorel.install=${install}`, "--filter", `label=zorel.agent=${agentId}`], { timeout: "15 seconds" }), (r) => r.stdout.split("\n").filter(Boolean))

    /**
     * Everything of this agent goes: its containers (any project) and its folders. An agent that had a computer needs
     * the engine to answer (a stopped Podman machine): else its containers would stay while this says they're gone.
     */
    const erase = Effect.fn("computer.erase")(function* (agentId: string) {
      if (!AGENT_ID.test(agentId)) return yield* failed("Not an agent id.")
      const own = join(folder, agentId)
      const { engine, problem } = yield* status(true)
      if (!engine && (yield* disk(fs.exists(own)))) return yield* failed(`Couldn't reach the engine to remove the computer: ${problem}`)
      if (engine) {
        const ids = yield* containersOf(engine, agentId, true)
        if (ids.length) yield* run(engine, ["rm", "-f", ...ids], { timeout: "1 minute" })
      }
      yield* disk(fs.remove(own, { recursive: true, force: true }))
    })

    /** The agent's computer as the person sees it (any of its project containers): working on one, running, stopped, off. */
    const state = Effect.fn("computer.state")(function* (agentId: string): Effect.fn.Return<ComputerState> {
      const { engine, problem } = yield* status()
      if (!engine) return { state: "unavailable", problem }
      const prefix = `zorel-${install}-${agentId.slice(0, 8)}-`
      const busy = [...phase].filter(([name]) => name.startsWith(prefix)).map(([, p]) => p)
      if (busy.length) return { state: busy.includes("pulling") ? "pulling" : "starting", problem: null }
      if ((yield* containersOf(engine, agentId, false)).length) return { state: "running", problem: null }
      return { state: (yield* containersOf(engine, agentId, true)).length ? "stopped" : "off", problem: null }
    })

    /**
     * Started from the agent's page (its computer outside any project, with the folders lent to it), in the background:
     * state() follows it. A failure shows as the state it leaves (off or stopped) and in the logs.
     */
    const start = (c: Omit<ComputerCall, "projectId">) => {
      const name = containerName(dataDir, c.agentId, null)
      return Effect.gen(function* () {
        if (!phase.has(name)) phase.set(name, "starting") // seen at once, before the engine answers
        yield* status().pipe(
          Effect.flatMap(({ engine }) => (engine ? ensure(engine, { ...c, projectId: null }) : Effect.void)),
          Effect.catch((e) => Effect.logWarning("computer start failed", e)),
          Effect.ensuring(Effect.sync(() => phase.delete(name))),
          Effect.forkIn(background)
        )
      })
    }

    /** Stopped and started again (a stuck server, a full disk cleaned up): every container of the agent. */
    const restart = Effect.fn("computer.restart")(function* (agentId: string) {
      const { engine, problem } = yield* status()
      if (!engine) return yield* failed(problem ?? "No container engine.")
      const ids = yield* containersOf(engine, agentId, true)
      if (ids.length) yield* run(engine, ["restart", "-t", "3", ...ids], { timeout: "2 minutes" })
    })

    /** The agent's own space (/work inside its computer outside any project), as a folder on this computer. */
    const workFolder = (agentId: string) => {
      if (!AGENT_ID.test(agentId)) return Effect.fail(failed("Not an agent id."))
      const work = workOf(agentId, null)
      return Effect.as(disk(fs.makeDirectory(work, { recursive: true })), work)
    }

    /** An archived agent's computers stop (they keep their files; a later use starts them again). */
    const stopAgent = Effect.fn("computer.stopAgent")(function* (agentId: string) {
      if (!found) return
      const ids = yield* containersOf(found, agentId, false)
      if (ids.length) yield* run(found, ["stop", "-t", "3", ...ids], { timeout: "1 minute" })
    })

    // Zorel is leaving: the containers it used stop (a `sleep infinity` would hold 3 GB otherwise). When the server closes
    // in order, through the engine as any other call; when the process just exits, by a command left to run on its own.
    const stopArgs = () => ["stop", "-t", "3", ...started]
    const onExit = () => {
      const engine = found && started.size ? Bun.which(found) : null
      if (engine) Bun.spawn([engine, ...stopArgs()], { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true }).unref()
    }
    yield* Effect.acquireRelease(Effect.sync(() => void process.on("exit", onExit)), () =>
      Effect.suspend(() => {
        process.off("exit", onExit)
        return found && started.size ? Effect.asVoid(run(found, stopArgs(), { timeout: "15 seconds" })) : Effect.void
      })
    )

    return { status, call, erase, state, start, restart, workFolder, stopAgent } as const
  })

/** The agents' own computers: one for the server, shared by the turns and the pages that show them. */
export class Computers extends Context.Service<Computers, Effect.Success<ReturnType<typeof makeComputers>>>()("Computers") {
  static layer = Layer.effect(Computers, makeComputers()).pipe(Layer.provide(BunServices.layer))
}

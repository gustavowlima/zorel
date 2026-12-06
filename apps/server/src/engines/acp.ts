// ACP engine (Agent Client Protocol, phase 5): one adapter for every agent CLI that speaks it — Gemini CLI
// (`gemini --acp`), OpenCode (`opencode acp`), and others the same way. Stateless like the CLI fallback: each turn
// starts the agent in ACP mode in the chat's folder, opens a session (with Zorel's tool gateway as an HTTP MCP server
// when the agent takes one), sends the layered context and the conversation as one prompt, and turns the agent's
// session/update notifications into text and work steps. JSON-RPC 2.0, one message per line on stdio.
// Permissions: the agent asks before acting; with access "ask" Zorel refuses (no approval card in a stateless turn,
// the reply says so), with "workspace" or "full" it allows once. Files and terminals stay the agent's own (Zorel
// declares neither capability), and Zorel's checkpoints still record what changed.
// Confinement: below "full", the whole agent process runs in the macOS sandbox (sandbox-exec, Seatbelt), so its
// shell, edits and every process or MCP server it starts can write only to the chat's folder ("workspace"), the
// temporary folders, caches and the CLI's own state. Reads, network and process starts stay open, as the access
// level says. On Linux the same rule runs in bubblewrap (bwrap: the whole system read-only, the roots bound writable),
// when it is installed. On Windows there is no such sandbox yet: below "full" the turn is refused.
// Reads: the person's home is closed except the project, the agent's own folder, the chat's attachments, the CLI's own
// folder and the tools a shell needs; Zorel's data and the credential folders stay closed even inside the project
// (fs-scope.ts, which also says what is not covered). This file only writes those rules in each sandbox's syntax.
import { existsSync, mkdirSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname } from "node:path"
import type { Access } from "@zorel/contracts"
import { Stream } from "effect"
import { commandStep, type EngineEvent, type NativeStep, STEP_DETAIL_MAX, STEP_TITLE_MAX } from "../engines.ts"
import { CACHE_PATHS, type Confinement, confinement, ensureReach, type Reach, real, type Rule, within } from "./fs-scope.ts"
import { approvalFor, decideCommand } from "./policy.ts"
import { type Approver, type NativeApproval, withoutAppEnv } from "./session.ts"
import { which } from "../cli/index.ts"
import { Rpc } from "./codex.ts"

interface AcpTurn {
  readonly bin: string
  readonly args: ReadonlyArray<string>
  readonly model: string // the agent's own model id; "default" keeps the agent's choice
  readonly cwd: string
  readonly prompt: string
  readonly access: Access
  readonly gatewayUrl?: string | undefined
  readonly web?: boolean // the agent may fetch and search the web
  readonly state?: ReadonlyArray<string> // folders (under home, or absolute) the CLI writes its own data to
  readonly reach: Reach // the agent's own folder, the chat's attachments and Zorel's data: what the sandbox opens or closes
  readonly env?: Readonly<Record<string, string>> // extra environment (OpenCode's injected config and the API key)
  readonly approve?: Approver | undefined // at "ask", each permission request becomes the turn's approval card
}

// OpenCode as the harness of an API-key model (phase 5): its config goes in OPENCODE_CONFIG_CONTENT, the key in an
// environment variable the config points to ({env:…}), so it never lands in a file; the person's own opencode.json
// and their Claude Code prompt and skills stay out (Zorel gives the context). Local servers (Ollama, LM Studio) are
// OpenAI-compatible providers at their URL.
export function opencodeEnv(provider: string, model: string, o: { key?: string | undefined; baseURL?: string | undefined }): Record<string, string> {
  const local = provider === "ollama" || provider === "lmstudio"
  const options: Record<string, string> = {}
  if (o.key) options.apiKey = "{env:ZOREL_PROVIDER_KEY}"
  if (o.baseURL && (local || provider === "openai")) options.baseURL = o.baseURL
  const block = local ? { npm: "@ai-sdk/openai-compatible", name: provider, options, models: { [model]: { name: model } } } : { options }
  const config = { $schema: "https://opencode.ai/config.json", model: `${provider}/${model}`, provider: { [provider]: block }, autoupdate: false }
  return {
    OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
    ...(o.key ? { ZOREL_PROVIDER_KEY: o.key } : {}),
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_DISABLE_EXTERNAL_SKILLS: "1",
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1"
  }
}

type Json = Record<string, any>
const PROTOCOL = 1
// The line a tool works on, when the agent's locations give one: the first location that has a line (ACP's own field).
export const lineOfLocations = (locations: ReadonlyArray<Json> | undefined): { line?: number } => {
  const line = (locations ?? []).map((l) => l.line).find((n): n is number => typeof n === "number")
  return line === undefined ? {} : { line }
}

// ACP tool kinds to Zorel's step kinds.
export const kindOf = (k: unknown): NativeStep["kind"] => (k === "read" ? "read" : k === "edit" || k === "delete" || k === "move" ? "edit" : k === "execute" ? "run" : k === "search" || k === "fetch" ? "search" : "tool")

const CANCELLED = { outcome: { outcome: "cancelled" } }
// The approval card's kind for an ACP tool kind.
const CARD_KIND: Record<string, NativeApproval["kind"]> = { edit: "edit", delete: "edit", move: "edit", execute: "command", fetch: "network" }

// The permission answer for an access level: the first "allow once" option, else cancelled.
export function permission(options: ReadonlyArray<{ optionId: string; kind: string }>, access: Access): Json {
  const allow = access !== "ask" && (options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind === "allow_always"))
  return allow ? { outcome: { outcome: "selected", optionId: allow.optionId } } : { outcome: { outcome: "cancelled" } }
}

const SANDBOX_EXEC = "/usr/bin/sandbox-exec"
const quote = (p: string) => JSON.stringify(p) // Seatbelt strings use the same escapes as JSON

// What a confined ACP agent may write besides the project and its own folder: tmp, toolchain caches, the CLI's state.
const writeExtra = (state: ReadonlyArray<string>) => [tmpdir(), "/tmp", "/private/tmp", ...CACHE_PATHS, ...state]

// The CLI's own folder when it lives in the person's home (the binary, and its install folder when it sits in <root>/bin,
// like ~/.opencode/bin/opencode), so a closed home doesn't stop it starting. Elsewhere the folder is open already.
const cliFolders = (path: string, home = real(homedir())): string[] => {
  const dir = dirname(real(path))
  const folders = basename(dir) === "bin" ? [dir, dirname(dir)] : [dir]
  return folders.filter((f) => within(home, f) && f !== home)
}

/** The rules of an ACP turn (fs-scope.ts confinement with what the CLI itself needs). */
export const acpConfinement = (path: string, t: Pick<AcpTurn, "access" | "cwd" | "state" | "reach">, home = homedir()): Confinement =>
  confinement({ cwd: t.cwd, reach: t.reach, access: t.access, read: cliFolders(path, real(home)), write: writeExtra(t.state ?? []), home })

// Seatbelt profile: everything allowed except writing outside the open folders (and the terminal devices a shell
// needs). Reads: file-read-data (contents and listings) is closed under a hidden folder and opened again under an open
// one; stat stays open so a path through a closed folder still resolves. Seatbelt applies the LAST rule that matches, so
// the rules go out a folder before what lies inside it: the narrowest wins.
const SEATBELT: Record<Rule["mode"], (p: string) => string[]> = {
  hide: (p) => [`(deny file-read-data (subpath ${p}))`, `(deny file-write* (subpath ${p}))`],
  read: (p) => [`(allow file-read-data (subpath ${p}))`, `(deny file-write* (subpath ${p}))`],
  write: (p) => [`(allow file-read-data (subpath ${p}))`, `(allow file-write* (subpath ${p}))`]
}
export const seatbeltProfile = (box: Confinement): string =>
  [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    ...box.rules.flatMap((r) => SEATBELT[r.mode](quote(r.path))),
    '(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/ptmx") (literal "/dev/dtracehelper") (regex #"^/dev/ttys[0-9]+$") (regex #"^/dev/fd/"))'
  ].join("\n")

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
export const bwrapArgs = (bwrap: string, box: Confinement) => [
  // --unshare-pid: the agent's /proc shows its own processes only, never the server's (its environment, its memory).
  bwrap, "--ro-bind", "/", "/", "--dev", "/dev", "--unshare-pid", "--proc", "/proc",
  ...box.rules.filter((r) => existsSync(r.path)).flatMap((r) => BWRAP[r.mode](r.path)),
  "--die-with-parent", "--"
]

// The command line for a turn: confined below "full"; undefined when it can't be confined here.
export function commandFor(path: string, t: Pick<AcpTurn, "args" | "access" | "cwd" | "state" | "reach">, platform = process.platform, bwrap = which("bwrap"), home = homedir()): string[] | undefined {
  if (t.access === "full") return [path, ...t.args]
  if (platform === "darwin" && existsSync(SANDBOX_EXEC)) return [SANDBOX_EXEC, "-p", seatbeltProfile(acpConfinement(path, t, home)), path, ...t.args]
  if (platform === "linux" && bwrap) return [...bwrapArgs(bwrap, acpConfinement(path, t, home)), path, ...t.args]
  return undefined
}

export function acpRun(t: AcpTurn): Stream.Stream<EngineEvent> {
  return Stream.fromAsyncIterable(run(t), (e) => e).pipe(Stream.catch((e) => Stream.make<EngineEvent[]>({ type: "error", message: String(e instanceof Error ? e.message : e), failure: { reason: "unavailable" } })))
}

async function* run(t: AcpTurn): AsyncGenerator<EngineEvent> {
  const path = which(t.bin)
  if (!path) {
    yield { type: "error", message: `${t.bin} is not installed or not on the PATH.`, failure: { reason: "unavailable" } }
    return
  }
  ensureReach(t.reach) // before the sandbox is built: bubblewrap binds only folders that exist
  const cmd = commandFor(path, t)
  if (!cmd) {
    yield { type: "error", message: process.platform === "linux" ? `${t.bin} runs confined in bubblewrap, which isn't installed (install the bubblewrap package), or give this agent Full access.` : `${t.bin} can't be confined on this system yet. Give this agent Full access to run it here.`, failure: { reason: "unavailable" } }
    return
  }
  mkdirSync(t.cwd, { recursive: true }) // a chat with no project works in <data>/runs/<chat>, which nothing has made yet (claude-sdk and codex do the same)
  const rpc = Rpc.start(cmd, { cwd: t.cwd, env: { ...withoutAppEnv(process.env), ...t.env }, name: t.bin, jsonrpc: true })
  const queue: EngineEvent[] = []
  let wake: (() => void) | undefined
  const push = (e: EngineEvent) => {
    queue.push(e)
    wake?.()
  }
  const request = (method: string, params: Json): Promise<Json> => rpc.request(method, params).then((r) => r ?? {})
  // A command's title is its summary when the agent gave one that isn't the command itself; otherwise "Run git".
  const labelOf = (u: Json): Pick<NativeStep, "title" | "detail" | "kind"> => {
    const kind = kindOf(u.kind)
    const title = String(u.title ?? "Tool")
    if (kind !== "run") return { kind, title, detail: "" }
    const command = typeof u.rawInput?.command === "string" ? u.rawInput.command : title
    return command === title ? { kind, ...commandStep(command) } : { kind, title: title.slice(0, STEP_TITLE_MAX), detail: command.slice(0, STEP_DETAIL_MAX) }
  }
  const steps = new Map<string, Pick<NativeStep, "title" | "detail" | "kind">>()
  let refused = 0

  // The agent's own requests: only permission is handled (others get "not handled").
  const answerPermission = async (params: Json): Promise<Json> => {
    const options = params.options ?? []
    const call = params.toolCall ?? {}
    if (call.kind === "fetch" && !t.web) return CANCELLED
    // "Ask first" asks for everything; at workspace a risky command (push, rm -rf, curl…) asks as it does under the
    // other engines: the confinement keeps writes in the folder but leaves the network open.
    const raw = call.rawInput?.command
    const command = Array.isArray(raw) ? raw.join(" ") : typeof raw === "string" ? raw : String(call.title ?? "")
    const asks = t.access === "ask" || (t.access === "workspace" && call.kind === "execute" && decideCommand("workspace", command, t.cwd, true) === "ask")
    if (!asks) return permission(options, t.access)
    if (!t.approve) return CANCELLED
    // The person decides on the turn's approval card while the agent waits.
    const title = String(call.title ?? "A tool call")
    const ok = await t.approve(approvalFor(CARD_KIND[String(call.kind)] ?? "tool", title, title, call.rawInput ?? call, t.cwd)).catch(() => false)
    return ok ? permission(options, "workspace") : CANCELLED
  }
  rpc.onRequest = async (method, params) => {
    if (method !== "session/request_permission") return undefined
    const answer = await answerPermission(params)
    if (answer.outcome.outcome === "cancelled") refused++
    return answer
  }

  // Its notifications: the reply's text, thinking and work steps.
  rpc.onNotification = (method, params) => {
    if (method !== "session/update") return
    const u = params.update ?? {}
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") push({ type: "text", delta: String(u.content.text ?? "") })
    else if (u.sessionUpdate === "agent_thought_chunk") push({ type: "thinking" })
    else if (u.sessionUpdate === "tool_call") {
      const step = labelOf(u)
      steps.set(u.toolCallId, step)
      push({ type: "step", step: { id: u.toolCallId, ...step, files: (u.locations ?? []).map((l: Json) => String(l.path)), ...lineOfLocations(u.locations), status: "running", output: "" } })
    } else if (u.sessionUpdate === "tool_call_update" && (u.status === "completed" || u.status === "failed")) {
      const step = steps.get(u.toolCallId) ?? labelOf(u)
      const text = (u.content ?? []).map((c: Json) => c?.content?.text ?? "").join("\n")
      push({ type: "step", step: { id: u.toolCallId, ...step, files: [], status: u.status === "completed" ? "ok" : "error", output: String(text).slice(0, 2000) } })
    }
  }

  const turn = (async () => {
    const init = await request("initialize", { protocolVersion: PROTOCOL, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
    const http = init.agentCapabilities?.mcpCapabilities?.http === true
    const mcpServers = t.gatewayUrl && http ? [{ type: "http", name: "zorel", url: t.gatewayUrl, headers: [] }] : []
    const session = await request("session/new", { cwd: t.cwd, mcpServers })
    const sessionId = String(session.sessionId)
    if (t.model && t.model !== "default") await request("session/set_model", { sessionId, modelId: t.model }).catch(() => undefined) // not every agent has it
    return request("session/prompt", { sessionId, prompt: [{ type: "text", text: t.prompt }] })
  })()
  let done: { stopReason?: string; usage?: { inputTokens?: number; outputTokens?: number; cachedReadTokens?: number } } | undefined
  let failed: Error | undefined
  void turn.then(
    (r) => {
      done = r
      wake?.()
    },
    (e: Error) => {
      failed = e
      wake?.()
    }
  )
  rpc.onExit = () => {
    if (!done && !failed) failed = new Error(rpc.exited)
    wake?.()
  }

  try {
    while (true) {
      while (queue.length) yield queue.shift()!
      if (done || failed) break
      await new Promise<void>((r) => {
        wake = r
      })
      wake = undefined
    }
    while (queue.length) yield queue.shift()!
    if (failed) {
      // An exit's message already names the agent and carries its stderr.
      const message = failed.message === rpc.exited ? failed.message : `${t.bin}: ${failed.message}${rpc.stderr ? `\n${rpc.stderr}` : ""}`
      yield { type: "error", message, failure: { reason: /auth|login|credential/i.test(`${message} ${rpc.stderr}`) ? "auth" : "unavailable" } }
      return
    }
    if (refused && !t.approve) yield { type: "text", delta: `\n\n_(${refused} action${refused > 1 ? "s" : ""} refused: this agent's access is "Ask first", and nobody was there to ask.)_` }
    // The prompt's answer carries the turn's tokens (OpenCode does; an agent that doesn't counts 0).
    const u = done?.usage
    yield { type: "done", usage: { inputTokens: Number(u?.inputTokens) || 0, outputTokens: Number(u?.outputTokens) || 0, ...(u?.cachedReadTokens ? { cachedTokens: Number(u.cachedReadTokens) } : {}) } }
  } finally {
    rpc.kill()
  }
}

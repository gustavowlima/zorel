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
import { existsSync, mkdirSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname } from "node:path"
import type { Access, FailureReason } from "@zorel/contracts"
import { Effect, Queue, Stream } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { commandStep, type EngineEvent, type NativeStep, STEP_DETAIL_MAX, STEP_TITLE_MAX } from "../engines"
import { bwrapArgs, bwrapPath } from "./bwrap"
import { SANDBOX_EXEC, seatbeltProfile } from "./seatbelt"
import { CACHE_PATHS, type Confinement, confinement, ensureReach, type Reach, real, type Rule, within } from "./fs-scope"
import { approvalFor, decideCommand } from "./policy"
import { type Approver, asked, EVENT_BUFFER, type NativeApproval, prepared, withoutAppEnv } from "./session"
import { which } from "../cli/index"
import { type Json, openRpc } from "./rpc"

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

const PROTOCOL = 1
// The line a tool works on, when the agent's locations give one: the first location that has a line (ACP's own field).
export const lineOfLocations = (locations: ReadonlyArray<Json> | undefined): { line?: number } => {
  const line = (locations ?? []).map((l) => l.line).find((n): n is number => typeof n === "number")
  return line === undefined ? {} : { line }
}

// ACP tool kinds to Zorel's step kinds.
export const kindOf = (k: unknown): NativeStep["kind"] => (k === "read" ? "read" : k === "edit" || k === "delete" || k === "move" ? "edit" : k === "execute" ? "run" : k === "search" || k === "fetch" ? "search" : "tool")

const CANCELLED: Json = { outcome: { outcome: "cancelled" } }
// The approval card's kind for an ACP tool kind.
const CARD_KIND: Record<string, NativeApproval["kind"]> = { edit: "edit", delete: "edit", move: "edit", execute: "command", fetch: "network" }

// The permission answer for an access level: the first "allow once" option, else cancelled.
export function permission(options: ReadonlyArray<{ optionId: string; kind: string }>, access: Access): Json {
  const allow = access !== "ask" && (options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind === "allow_always"))
  return allow ? { outcome: { outcome: "selected", optionId: allow.optionId } } : CANCELLED
}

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

// The command line for a turn: confined below "full"; undefined when it can't be confined here.
export function commandFor(path: string, t: Pick<AcpTurn, "args" | "access" | "cwd" | "state" | "reach">, platform = process.platform, bwrap: string | null | undefined = bwrapPath(), home = homedir()): string[] | undefined {
  if (t.access === "full") return [path, ...t.args]
  if (platform === "darwin" && existsSync(SANDBOX_EXEC)) return [SANDBOX_EXEC, "-p", seatbeltProfile(acpConfinement(path, t, home)), path, ...t.args]
  if (platform === "linux" && bwrap) return [...bwrapArgs(bwrap, acpConfinement(path, t, home)), path, ...t.args]
  return undefined
}

const failed = (message: string, reason: FailureReason = "unavailable"): EngineEvent => ({ type: "error", message, failure: { reason } })

// The agent lives in the turn's scope: it ends with the turn, or at once on Stop, with a permission it still waits on.
export const acpRun = (t: AcpTurn): Stream.Stream<EngineEvent, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Stream.callback<EngineEvent, never, ChildProcessSpawner.ChildProcessSpawner>(
    (out) =>
      run(t, (e) => Effect.asVoid(Queue.offer(out, e))).pipe(
        Effect.scoped,
        Effect.catch((e) => {
          const message = e._tag === "CliFailed" || e.gone ? e.message : `${t.bin}: ${e.message}` // one that's gone already names the agent and carries its stderr
          return Queue.offer(out, failed(message, /SUBSCRIPTION_REQUIRED/.test(message) ? "billing" : /auth|login|credential/i.test(message) ? "auth" : "unavailable")) // Antigravity: the account's plan doesn't include it
        }),
        Effect.andThen(Queue.end(out))
      ),
    { bufferSize: EVENT_BUFFER }
  )

// A command's title is its summary when the agent gave one that isn't the command itself; otherwise "Run git".
const labelOf = (u: Json): Pick<NativeStep, "title" | "detail" | "kind"> => {
  const kind = kindOf(u.kind)
  const title = String(u.title ?? "Tool")
  if (kind !== "run") return { kind, title, detail: "" }
  const command = typeof u.rawInput?.command === "string" ? u.rawInput.command : title
  return command === title ? { kind, ...commandStep(command) } : { kind, title: title.slice(0, STEP_TITLE_MAX), detail: command.slice(0, STEP_DETAIL_MAX) }
}

// The agent's session/update notifications as events: the reply's text, thinking and work steps.
const updates = () => {
  const steps = new Map<string, Pick<NativeStep, "title" | "detail" | "kind">>()
  return (u: Json): EngineEvent | undefined => {
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") return { type: "text", delta: String(u.content.text ?? "") }
    if (u.sessionUpdate === "agent_thought_chunk") return { type: "thinking" }
    if (u.sessionUpdate === "tool_call") {
      const step = labelOf(u)
      steps.set(u.toolCallId, step)
      return { type: "step", step: { id: u.toolCallId, ...step, files: (u.locations ?? []).map((l: Json) => String(l.path)), ...lineOfLocations(u.locations), status: "running", output: "" } }
    }
    if (u.sessionUpdate === "tool_call_update" && (u.status === "completed" || u.status === "failed")) {
      const step = steps.get(u.toolCallId) ?? labelOf(u)
      const text = (u.content ?? []).map((c: Json) => c?.content?.text ?? "").join("\n")
      return { type: "step", step: { id: u.toolCallId, ...step, files: [], status: u.status === "completed" ? "ok" : "error", output: String(text).slice(0, 2000) } }
    }
    return undefined
  }
}

// The agent asks before it acts: what it gets back.
const answerPermission = (t: AcpTurn, params: Json): Effect.Effect<Json> => {
  const options = params.options ?? []
  const call = params.toolCall ?? {}
  if (call.kind === "fetch" && !t.web) return Effect.succeed(CANCELLED)
  // "Ask first" asks for everything; at workspace a risky command (push, rm -rf, curl…) asks as it does under the
  // other engines: the confinement keeps writes in the folder but leaves the network open.
  const raw = call.rawInput?.command
  const command = Array.isArray(raw) ? raw.join(" ") : typeof raw === "string" ? raw : String(call.title ?? "")
  const asks = t.access === "ask" || (t.access === "workspace" && call.kind === "execute" && decideCommand("workspace", command, t.cwd, true) === "ask")
  if (!asks) return Effect.succeed(permission(options, t.access))
  if (!t.approve) return Effect.succeed(CANCELLED)
  // The person decides on the turn's approval card while the agent waits.
  const title = String(call.title ?? "A tool call")
  return Effect.map(asked(t.approve, approvalFor(CARD_KIND[String(call.kind)] ?? "tool", title, title, call.rawInput ?? call, t.cwd)), (ok) => (ok ? permission(options, "workspace") : CANCELLED))
}

const run = Effect.fnUntraced(function* (t: AcpTurn, emit: (e: EngineEvent) => Effect.Effect<void>) {
  const path = which(t.bin)
  if (!path) return yield* emit(failed(`${t.bin} is not installed or not on the PATH.`))
  // Before the sandbox is built: bubblewrap binds only folders that exist. A chat with no project works in
  // <data>/runs/<chat>, which nothing has made yet.
  yield* prepared(() => {
    ensureReach(t.reach)
    mkdirSync(t.cwd, { recursive: true })
  })
  const cmd = commandFor(path, t)
  if (!cmd) return yield* emit(failed(process.platform === "linux" ? `${t.bin} runs confined in bubblewrap, which isn't installed or can't start here (docs/server.md), or give this agent Full access.` : `${t.bin} can't be confined on this system yet. Give this agent Full access to run it here.`))
  const eventOf = updates()
  let refused = 0
  const rpc = yield* openRpc(cmd, {
    cwd: t.cwd,
    env: { ...withoutAppEnv(process.env), ...t.env },
    name: t.bin,
    jsonrpc: true,
    onNotification: (method, params) => {
      const event = method === "session/update" ? eventOf(params.update ?? {}) : undefined
      return event ? emit(event) : Effect.void
    },
    // The agent's own requests: only permission is handled (others get "not handled").
    onRequest: (method, params) =>
      method === "session/request_permission"
        ? Effect.tap(answerPermission(t, params), (answer) => Effect.sync(() => {
            if (answer.outcome.outcome === "cancelled") refused++
          }))
        : Effect.succeed(undefined)
  })
  const init = yield* rpc.request("initialize", { protocolVersion: PROTOCOL, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
  const http = init?.agentCapabilities?.mcpCapabilities?.http === true
  const mcpServers = t.gatewayUrl && http ? [{ type: "http", name: "zorel", url: t.gatewayUrl, headers: [] }] : []
  const session = yield* rpc.request("session/new", { cwd: t.cwd, mcpServers })
  const sessionId = String(session?.sessionId)
  if (t.model && t.model !== "default") yield* rpc.request("session/set_model", { sessionId, modelId: t.model }).pipe(Effect.catch((e) => Effect.logDebug(`${t.bin} kept its own model`, e.message))) // not every agent has it
  const done = yield* rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text: t.prompt }] })
  if (refused && !t.approve) yield* emit({ type: "text", delta: `\n\n_(${refused} action${refused > 1 ? "s" : ""} refused: this agent's access is "Ask first", and nobody was there to ask.)_` })
  // The prompt's answer carries the turn's tokens (OpenCode does; an agent that doesn't counts 0).
  const u = done?.usage
  yield* emit({ type: "done", usage: { inputTokens: Number(u?.inputTokens) || 0, outputTokens: Number(u?.outputTokens) || 0, ...(u?.cachedReadTokens ? { cachedTokens: Number(u.cachedReadTokens) } : {}) } })
})

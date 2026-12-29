// Native Claude session (ARCHITECTURE §6, adapter `claude-sdk`): one live Claude Code process per
// (chat, agent), reused across turns through the Agent SDK's streaming input. The second turn in the
// same chat does not spawn a process; model switches use setModel. The gateway URL is fixed for the
// session (the runtime swaps the tools behind it). Built-in tools: files and shell in the workspace only
// (ARCHITECTURE §9.2); `canUseTool` applies the agent's access level and asks the person through Zorel.
// The SDK runs the user's installed `claude` (pathToClaudeCodeExecutable): its bundled binary is never
// used and never shipped, and Zorel never reads the CLI login (CLAUDE_CONFIG_DIR only picks the account).
import { type HookInput, type HookJSONOutput, type PermissionResult, type Query, query, type SDKMessage, type SDKUserMessage, type SpawnedProcess } from "@anthropic-ai/claude-agent-sdk"
import type { Access, AccountWindow } from "@zorel/contracts"
import { Cache, Cause, Deferred, Duration, Effect, Exit, Option, Queue, Scope, Stream } from "effect"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { basename, relative, resolve } from "node:path"
import { type CliModel, claudeParser, classifyMessage, type EngineEvent, type NativeStep, splitModel, STEP_DETAIL_MAX, STEP_TITLE_MAX, type TurnFile } from "#server/engines"
import { bwrapPath } from "#server/engines/bwrap"
import { confinement, ensureReach, type Reach, within } from "#server/engines/fs-scope"
import { approvalFor, decideCommand, decideEdit, decideRead, globRoot, sandboxBlock, sandboxNoticeText } from "#server/engines/policy"
import { type Approver, asked, CliFailed, type EngineSession, EVENT_BUFFER, GATEWAY_TOOL_TIMEOUT_MS, INTERRUPT_GRACE_MS, type NativeApproval, prepared, withoutAppEnv } from "#server/engines/session"
import { which } from "../cli/index"
import { reasonOf } from "#server/lib/command"
import { scopedFork, staysRunning } from "#server/lib/scoped-run"

const GATEWAY = "zorel"
// Claude Code's own tools Zorel turns on: files and shell, plus web search and fetch when the agent may use the web.
// Agent: helpers that only read (spec 061). No notebooks.
const NATIVE_TOOLS = ["Read", "Glob", "Grep", "Edit", "Write", "Bash", "Agent"]
const HELPER = "helper"
const HELPERS = {
  [HELPER]: {
    description: "Looks things up in the project (reads and searches files) and reports back. It can't edit, run commands or use Zorel's tools. Use several at once when a question splits into independent parts, or when reading a lot would crowd your own work; for one or two files, read them yourself.",
    prompt: "You look things up in a project for another agent. Read and search files; you can't change anything. Answer exactly what was asked, short, with the paths and line numbers that prove it, and say what you didn't find.",
    tools: ["Read", "Glob", "Grep"],
    model: "haiku",
    maxTurns: 40
  }
}
// Every helper is Zorel's read-only one, whatever kind was asked for (the person's own Claude Code agents may edit), and
// the reply waits for it: one left in the background would report after the turn is over, in a turn nobody asked for.
export const helperHook = async (input: HookInput): Promise<HookJSONOutput> =>
  input.hook_event_name === "PreToolUse" && typeof input.tool_input === "object"
    ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...input.tool_input, subagent_type: HELPER, run_in_background: false } } }
    : {}
const WEB_TOOLS = ["WebSearch", "WebFetch"]
const DENIED = "The user denied this. Don't try it again without asking."

const kindOf = (tool: string): NativeStep["kind"] =>
  tool === "Read" ? "read" : tool === "Glob" || tool === "Grep" ? "search" : tool === "Edit" || tool === "Write" ? "edit" : tool === "Bash" ? "run" : "tool"

// A path as the step shows it: relative to the folder the agent works in.
const relTo = (cwd: string, p: unknown) => (typeof p === "string" ? relative(cwd, p) || p : "")

// The line an Edit starts at: where its old text is in the file as it is before the edit. No line when the text isn't
// there (a file that changed) or the file can't be read; a line is a hint, so that is logged and the step shows the file.
const EDIT_LINE_MAX_BYTES = 2 * 1024 * 1024
export function editLine(file: unknown, oldText: unknown): { line?: number } {
  if (typeof file !== "string" || typeof oldText !== "string" || !oldText) return {}
  try {
    if (statSync(file).size > EDIT_LINE_MAX_BYTES) return {}
    const text = readFileSync(file, "utf8")
    const at = text.indexOf(oldText)
    return at < 0 ? {} : { line: text.slice(0, at).split("\n").length }
  } catch (e) {
    console.warn(`[claude] no line for an edit of ${file}:`, e instanceof Error ? e.message : e)
    return {}
  }
}

// A URL without its query and fragment (signed links and `?token=` stay out of the saved step); an unparsable one is
// cut at its first `?` or `#` and at 80 characters.
function bareUrl(raw: string): string {
  try {
    const u = new URL(raw)
    return u.origin + u.pathname
  } catch {
    return raw.slice(0, 80).split(/[?#]/)[0]!
  }
}

// A tool call as a summary plus what it stands for. Bash carries its own `description` ("Check git status"), so the
// title is that and the command is the detail; the others are built from their input.
export function describeTool(name: string, input: Record<string, any>, cwd: string): Pick<NativeStep, "title" | "detail"> {
  const rel = (p: unknown) => relTo(cwd, p)
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
  const one = (title: string, detail = "") => ({ title: title.slice(0, STEP_TITLE_MAX), detail: detail.slice(0, STEP_DETAIL_MAX) })
  switch (name) {
    case "Bash":
      return one(text(input.description) || "Run a command", String(input.command ?? ""))
    case "Read":
    case "Edit":
    case "Write": {
      const file = rel(input.file_path)
      return one(file ? `${name} ${basename(file)}` : name, file)
    }
    case "Grep":
      return one(`Search for ${text(input.pattern)}`, rel(input.path))
    case "Glob":
      return one(`Find ${text(input.pattern)}`, rel(input.path))
    case "WebFetch":
      return one("Read a page", bareUrl(text(input.url)))
    case "WebSearch":
      return one("Search the web", text(input.query))
    case "Agent":
      return one(text(input.description) || name, text(input.prompt))
    default:
      return one(name)
  }
}

// What a helper answered, without the frame Claude Code puts around it for the model.
const reportOf = (text: string) => /The report follows:\n([\s\S]*?)\n(?:agentId: |<usage>|$)/.exec(text)?.[1]?.replace(/^ {2}/gm, "") ?? text
const helperOf = (m: SDKMessage) => ("parent_tool_use_id" in m && m.parent_tool_use_id) || undefined // the Agent call a helper's message belongs to

// Native tool calls as steps: `tool_use` in an assistant message starts one, its `tool_result` ends it. A helper's own
// steps come one by one too, each named after what that helper was asked.
// lineOf reads an edit's line from the file (editLine); a test passes its own.
function stepTracker(cwd: string, lineOf: typeof editLine = editLine) {
  const open = new Map<string, NativeStep>()
  const rel = (p: unknown) => relTo(cwd, p)
  return (m: SDKMessage): EngineEvent[] => {
    const raw = m.type === "assistant" || m.type === "user" ? m.message.content : undefined
    const content = Array.isArray(raw) ? raw : []
    const out: EngineEvent[] = []
    for (const block of content) {
      if (block.type === "tool_use" && !block.name.startsWith("mcp__")) {
        const input: Record<string, unknown> = typeof block.input === "object" && block.input !== null ? { ...block.input } : {}
        const { title, detail } = describeTool(block.name, input, cwd)
        const helper = open.get(helperOf(m) ?? "")
        const step: NativeStep = { id: block.id, kind: kindOf(block.name), title: (helper ? `${helper.title}: ${title}` : title).slice(0, STEP_TITLE_MAX), detail, files: input.file_path ? [rel(input.file_path)] : [], ...(block.name === "Edit" ? lineOf(input.file_path, input.old_string) : {}), status: "running", output: "" }
        open.set(block.id, step)
        out.push({ type: "step", step })
      } else if (block.type === "tool_result" && open.has(block.tool_use_id)) {
        const started = open.get(block.tool_use_id)!
        open.delete(block.tool_use_id)
        const said = typeof block.content === "string" ? block.content : Array.isArray(block.content) ? block.content.map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("") : ""
        const text = reportOf(said)
        const refused = block.is_error === true && text.includes(DENIED.slice(0, 20))
        out.push({ type: "step", step: { ...started, status: refused ? "refused" : block.is_error ? "error" : "ok", output: text.slice(0, 4000) } })
      }
    }
    return out
  }
}

// What canUseTool answers: the access level decides; what needs the person goes to Zorel's approval card.
// also: folders the agent may edit besides cwd (its own); hidden: closed ones that win inside them (fs-scope.ts).
export function permissions(access: Access, cwd: string, approve: Approver, web = false, skills = false, confined = false, also: ReadonlyArray<string> = [], hidden: ReadonlyArray<string> = []) {
  return (tool: string, input: Record<string, unknown>, blockedPath?: string): Effect.Effect<PermissionResult> => {
    const allow = Effect.succeed<PermissionResult>({ behavior: "allow", updatedInput: input })
    const deny = Effect.succeed<PermissionResult>({ behavior: "deny", message: DENIED })
    if (tool.startsWith("mcp__")) return allow // the gateway applies the server's mode and its approvals
    if (WEB_TOOLS.includes(tool)) return web ? allow : deny // the agent's web permission
    if (tool === "Skill") return skills ? allow : deny // reading a skill; what it then does goes through the rules above
    // Read/Edit/Write name it file_path; Grep and Glob name it path.
    const path = typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : blockedPath
    let decision: "allow" | "ask"
    let request: NativeApproval
    if (tool === "Bash") {
      const command = String(input.command ?? "")
      decision = decideCommand(access, command, cwd, confined)
      request = approvalFor("command", "Bash", `Run ${command.slice(0, 200)}`, command, cwd)
    } else if (tool === "Edit" || tool === "Write") {
      decision = decideEdit(access, cwd, path ?? "", also, hidden)
      request = approvalFor("edit", tool, `${tool === "Write" ? "Write" : "Edit"} ${path ? relative(cwd, path) || path : "a file"}`, input, cwd)
    } else if (tool === "Read" || tool === "Glob" || tool === "Grep") {
      // Glob's pattern can leave the folder by itself ("/etc/*", "../../.ssh/*"), and Grep's glob filter too.
      const pattern = tool === "Glob" ? input.pattern : tool === "Grep" ? input.glob : undefined
      const reads = [path, ...(typeof pattern === "string" ? [globRoot(resolve(cwd, path ?? "."), pattern)] : [])]
      decision = reads.every((p) => decideRead(access, cwd, p, also, hidden) === "allow") ? "allow" : "ask"
      request = approvalFor("tool", tool, `Read ${path ?? "outside the project"}`, input, cwd)
    } else return deny // not a tool Zorel turned on
    if (decision === "allow") return allow
    return Effect.flatMap(asked(approve, request), (ok) => (ok ? allow : deny))
  }
}

// Below full access the shell runs in Claude Code's OS sandbox where there is one (Seatbelt on macOS; bubblewrap and
// socat on Linux): writes only inside the folder (and temp), no network, and no way for the model to step out of it.
// Without one (Windows) the shell is held by decideCommand's read-only rule instead.
export const canSandbox = (platform = process.platform, which = Bun.which) => platform === "darwin" || (platform === "linux" && !!bwrapPath(which, platform) && !!which("socat"))
// Two layers, because the SDK filters `managedSettings` to restrictions only (what would widen is dropped without a
// word): the policy tier holds what the user's own settings must never loosen; the flag layer (`sandbox` option)
// carries what is a choice of Zorel's. `allowLocalBinding` (dev servers on localhost, tests that open a port) and
// `autoAllowBashIfSandboxed: false` (every command still goes through canUseTool) are not restrictions the policy tier
// keeps, so they go there. The flag layer outranks the user's, project's and local settings.
export const SANDBOX_POLICY = {
  enabled: true,
  failIfUnavailable: true, // never run unconfined while the rules assume a sandbox
  allowUnsandboxedCommands: false,
  network: { strictAllowlist: true, allowedDomains: [] as string[] }
}
export const SANDBOX_FLAG = {
  autoAllowBashIfSandboxed: false,
  network: { allowLocalBinding: true }
}
// The sites an agent was granted go in the policy tier too, and not the flag layer: `strictAllowlist` (set there) makes
// the SDK ignore allowedDomains from every source but managed settings. The tier is written per session from the agent's
// own list, which the user's settings can't change. Checked with the SDK's resolveSettings: the policy keeps the hosts.
// The sandbox allows hosts, not ports: a site's :port is left out here, so a port-only grant allows the whole host.
export const sandboxPolicy = (hosts: ReadonlyArray<string>) => ({ ...SANDBOX_POLICY, network: { ...SANDBOX_POLICY.network, allowedDomains: [...new Set(hosts.map((h) => h.replace(/:\d+$/, "")))] } })
// The sandboxed shell's files (fs-scope.ts confinement, in the SDK's syntax): the project and tmp are the SDK's own;
// the agent's folder and a worktree's main .git are added to writes, and the closed folders are closed to reads. For
// reads the SDK applies the narrower rule; for writes a denied folder closes all inside it, the agent's own folder and
// copy in Zorel's data included. So only a closed folder inside an open one is denied: no other can be written anyway.
export function sandboxFiles(cwd: string, reach: Reach, access: Access = "workspace") {
  const box = confinement({ cwd, reach, access })
  return { denyRead: box.read.deny, allowRead: box.read.allow, allowWrite: box.write, denyWrite: box.read.deny.filter((d) => box.write.some((w) => within(w, d))) }
}
// The settings layers a session opens with. Without a sandbox (full access, or Windows) only the policy lock remains.
// The folders go in the flag layer: they widen (allowRead, allowWrite), which the policy tier would drop.
export const settingsLayers = (confined: boolean, hosts: ReadonlyArray<string> = [], files?: ReturnType<typeof sandboxFiles>) => ({
  managedSettings: { ...SETTINGS.managedSettings, ...(confined && { sandbox: sandboxPolicy(hosts) }) },
  ...(confined && { sandbox: { ...SANDBOX_FLAG, ...(files && { filesystem: files }) } })
})

// Shell output the sandbox stopped (policy.ts sandboxBlock) gets a note for the model: the output itself is left as it
// is. A command that exits with an error comes as PostToolUseFailure (its text is `error`, not `tool_response`), so both
// events are read. Only a sandboxed session can be stopped by it.
// A Bash result is { stdout, stderr }; anything else is read as the text it is, or as JSON.
const outputText = (response: unknown): string => {
  if (typeof response === "string") return response
  if (!response || typeof response !== "object") return ""
  const { stdout, stderr } = response as { stdout?: unknown; stderr?: unknown }
  return typeof stdout === "string" || typeof stderr === "string" ? [stdout, stderr].filter((s): s is string => typeof s === "string").join("\n") : JSON.stringify(response)
}
export const sandboxNotice = (response: unknown): string | undefined => {
  const block = sandboxBlock(outputText(response))
  return block ? sandboxNoticeText(block) : undefined
}
// Async because the SDK wants a promise.
export const sandboxHook = async (input: HookInput): Promise<HookJSONOutput> => {
  if (input.hook_event_name === "PostToolUse") {
    const notice = sandboxNotice(input.tool_response)
    return notice ? { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: notice } } : {}
  }
  if (input.hook_event_name === "PostToolUseFailure") {
    const notice = sandboxNotice(input.error)
    return notice ? { hookSpecificOutput: { hookEventName: "PostToolUseFailure", additionalContext: notice } } : {}
  }
  return {}
}

// If a steered turn stays silent this long after a `result` that was held back, it is closed with what it has. The
// uuid rule decides everything on the normal path; this only keeps a message the CLI dropped from freezing the turn.
const STEER_LIMIT_MS = 30_000

// Mid-turn steering: a message pushed to the CLI while it answers. Claude Code folds it into the running turn at the
// next tool boundary, or, when that boundary has passed, answers it in a turn of its own right after this one's
// `result`. Every message carries a uuid, and the CLI stamps the frames of a turn with the uuids it has consumed
// (`user_message_uuids`), so what a frame or a `result` belongs to is read, not timed:
// - a `result` while a steer is still unconsumed is only a segment; the turn ends at the first `result` with none;
// - a steer left unconsumed by a stop or by the limit would still run in the CLI, out of sight: the session is then
//   closed (the next turn opens a new one), so Stop really stops and nothing an agent does goes unseen. What a closing
//   CLI still sends is an orphan's: skipped until a frame shows the next turn's own uuid;
// - steering is only accepted once the CLI has been seen stamping a uuid of ours, so a CLI that ignores uuids
//   never gets a steer it could not account for (the runtime stops the turn and sends the message instead).
// It runs nothing: a plain state machine with one timer, which `end` clears; what the limit does is the session's.
export function steerGate(opts: { limitMs?: number; onLimit?: () => void } = {}) {
  const limitMs = opts.limitMs ?? STEER_LIMIT_MS
  let live = false
  let own = ""
  let stamps = false
  let orphanTurn = false // frames of an orphan's turn are coming; its `result` ends the skipping
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = new Set<string>()
  const orphans = new Set<string>()
  const skipping = () => orphans.size > 0 || orphanTurn
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const arm = () => {
    stop()
    timer = setTimeout(() => {
      timer = undefined
      if (skipping()) {
        console.warn("[claude] a stopped steer never showed up: no longer skipping its frames")
        orphans.clear()
        orphanTurn = false
        // A turn that has seen nothing but skipped frames never got its own stamp: its `result` may be among the
        // skipped, so it is closed here instead of waiting for the runtime's stall guard.
        if (live) opts.onLimit?.()
      } else if (pending.size) {
        console.warn("[claude] a steer was never consumed: closing the turn with what it has")
        for (const id of pending) orphans.add(id)
        pending.clear()
        opts.onLimit?.()
      }
    }, limitMs)
  }
  return {
    begin(ownId: string) {
      live = true
      own = ownId
      pending.clear()
      if (skipping()) arm()
    },
    end() {
      stop()
      live = false
      pending.clear()
    },
    // False when no turn is running or the CLI has not shown it stamps our uuids (the caller sends it another way).
    accept(id: string) {
      if (!live || !stamps) return false
      pending.add(id)
      return true
    },
    // The steers the CLI has not taken yet become orphans (a stop or the limit); how many, so the caller can close the
    // session before the CLI runs them as turns of their own.
    abandon() {
      const left = pending.size
      for (const id of pending) orphans.add(id)
      pending.clear()
      return left
    },
    // A frame names the sends the CLI has taken into its turn.
    consumed(ids: ReadonlyArray<string> | undefined) {
      for (const id of ids ?? []) pending.delete(id)
    },
    // What to do with a message: "skip" (an orphan's), "pass", "segment" (a `result` that is not the last) or "finish".
    see(type: string, ids: ReadonlyArray<string> = []): "pass" | "skip" | "segment" | "finish" {
      let theirs = false
      for (const id of ids) {
        if (id === own || pending.has(id)) stamps = true
        pending.delete(id)
        if (orphans.delete(id)) theirs = true
      }
      if (ids.includes(own)) {
        orphans.clear() // an orphan batched with this turn's message is answered here
        orphanTurn = false
      } else if (theirs) orphanTurn = true
      if (skipping()) {
        if (type === "result") orphanTurn = false
        arm()
        return "skip"
      }
      if (type !== "result") {
        if (timer) arm() // still waiting on a steer: any sign of life restarts the clock
        return "pass"
      }
      if (!pending.size) {
        stop()
        return "finish"
      }
      arm()
      return "segment"
    }
  }
}

// One `done` for the whole turn: the last result with the usage of every segment added up.
const USAGE_KEYS = ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const
export function mergeResults(segments: ReadonlyArray<SDKMessage>, last: SDKMessage): SDKMessage {
  if (!segments.length || last.type !== "result") return last
  const usage: Record<string, number> = {}
  for (const r of [...segments, last]) {
    const u = r.type === "result" ? r.usage : undefined
    for (const k of USAGE_KEYS) usage[k] = (usage[k] ?? 0) + (u?.[k] ?? 0)
  }
  return { ...last, usage: { ...last.usage, ...usage } }
}

// The cost is not summed: `total_cost_usd` is cumulative for the session (each result carries the running total), and
// Zorel prices a turn from its tokens anyway. `usage` is per turn, so the segments' usage is added.
// A segment that failed is not folded into the usage: it goes to the turn as the error it is.
const failedResult = (m: SDKMessage) => m.type === "result" && (m.is_error === true || m.subtype !== "success")
const consumedBy = (m: SDKMessage): string[] => {
  const f = m as { user_message_uuids?: string[]; user_message_uuid?: string }
  return f.user_message_uuids ?? (f.user_message_uuid ? [f.user_message_uuid] : [])
}

// Claude Code's own settings: the user's, the project's and the local ones load, so the
// CLI's slash commands, skills and CLAUDE.md files are there. Two locks keep Zorel in charge: only the policy
// tier's permission rules count (none: every tool call goes through Zorel's canUseTool and access level, a
// file's allow list or a bypass default mode never applies) and no hook runs. MCP stays strict (the gateway).
const SETTINGS = {
  settingSources: ["user", "project", "local"] as ["user", "project", "local"],
  permissionMode: "default" as const,
  managedSettings: { allowManagedPermissionRulesOnly: true, disableAllHooks: true }
}

// A promise of the SDK's or Bun's, its rejection as a failure.
const attempt = <A>(ask: () => Promise<A>) => Effect.tryPromise({ try: ask, catch: (e) => new CliFailed({ message: reasonOf(e) }) })

// Text plus images as content blocks (base64, read when the turn is sent). A CLI slash command goes last, as a
// block of its own: Claude Code expands `/name …` only when it opens the message's last text block.
const userMessage = (text: string, images: ReadonlyArray<TurnFile> = [], command?: string): Effect.Effect<SDKUserMessage, CliFailed> => {
  const message = (content: SDKUserMessage["message"]["content"]): SDKUserMessage => ({ type: "user", message: { role: "user", content }, parent_tool_use_id: null })
  if (command) return Effect.succeed(message([...(text ? [{ type: "text" as const, text }] : []), { type: "text", text: command }]))
  if (!images.length) return Effect.succeed(message(text))
  return Effect.forEach(images, (f) =>
    Effect.map(attempt(() => Bun.file(f.path).bytes()), (bytes) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: f.mime as "image/png" | "image/jpeg" | "image/gif" | "image/webp", data: bytes.toBase64() }
    }))
  ).pipe(Effect.map((blocks) => message([{ type: "text", text }, ...blocks])))
}

// The SDK replaces the child env entirely: copy ours, minus undefined values.
// macOS ships bash 3.2 as /bin/bash (it refuses a heredoc inside `$(...)` and more), and the app may start with that
// as $SHELL: Claude Code's commands run in zsh there, unless the person set a shell of their own.
export function childEnv(configDir: string | undefined, platform: NodeJS.Platform = process.platform, base: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync) {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(withoutAppEnv(base))) if (v !== undefined) env[k] = v
  if (platform === "darwin" && !env.CLAUDE_CODE_SHELL && exists("/bin/zsh")) env.CLAUDE_CODE_SHELL = "/bin/zsh"
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir
  // A gateway call may wait on an approval card (up to 30 min): Claude Code's MCP timeout must outlast it.
  env.MCP_TOOL_TIMEOUT = String(GATEWAY_TOOL_TIMEOUT_MS)
  // Claude Code ≥ 2.1.187 also aborts a call with no response for 5 min (an unanswered question did): same window.
  env.CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT = String(GATEWAY_TOOL_TIMEOUT_MS)
  return env
}

interface ClaudeSessionOptions {
  readonly model: string // "<provider>/<model>"
  readonly system: string // stable part of the context; a change means a new session
  readonly cwd: string
  readonly reach: Reach // the agent's own folder and what the sandbox closes around it
  readonly gatewayUrl: string
  readonly configDir?: string | undefined // account login folder (§6.1); undefined = the CLI's default login
  readonly access: Access
  readonly web: boolean
  readonly nativeSkills: boolean
  readonly hosts?: ReadonlyArray<string> | undefined // sites the sandbox lets the shell reach (granted to the agent)
  readonly approve: Approver
}

// The session has a scope of its own, inside the caller's: closing it ends Claude Code. A string: why it couldn't open.
export const openClaudeSession = Effect.fnUntraced(function* (o: ClaudeSessionOptions) {
  const bin = which("claude")
  if (!bin) return "claude isn't installed or isn't on the PATH."
  yield* prepared(() => {
    mkdirSync(o.cwd, { recursive: true })
    ensureReach(o.reach)
  })
  const files = sandboxFiles(o.cwd, o.reach, o.access)
  const confined = o.access !== "full" && canSandbox()
  const permit = permissions(o.access, o.cwd, o.approve, o.web, o.nativeSkills, confined, [o.reach.workDir], files.denyRead)
  const scope = yield* Effect.flatMap(Effect.scope, Scope.fork)
  const close = Scope.close(scope, Exit.void)
  const box = yield* Queue.bounded<SDKUserMessage, Cause.Done>(16) // what the SDK reads the person's messages from
  let model = splitModel(o.model).model
  let effort: string | null = null // the session starts at the model's default
  let listener: ((m: SDKMessage | undefined) => Effect.Effect<unknown>) | undefined // undefined message: process ended
  let ended: string | undefined
  let pid: number | undefined
  let limit: Effect.Effect<unknown> | undefined // closes the running turn when a steer was never consumed (see steerGate)
  // A steer the CLI holds but never answered in this turn: after the turn the session closes, so the CLI can't run it
  // unseen (the runtime opens a new session for the next turn).
  let retire = false
  const shut = (why: string) =>
    Effect.suspend(() => {
      ended ??= why
      return close
    })
  const fork = yield* Scope.provide(scopedFork, scope)
  const gate = steerGate({ onLimit: () => limit && void fork(limit) })
  const q = yield* Effect.sync(() => query({
    prompt: Stream.toAsyncIterable(Stream.fromQueue(box)),
    options: {
      model,
      systemPrompt: o.system,
      cwd: o.cwd,
      pathToClaudeCodeExecutable: bin,
      // The Skill tool only when the person lets Claude Code use its own skills (Settings › Skills).
      tools: [...NATIVE_TOOLS, ...(o.web ? WEB_TOOLS : []), ...(o.nativeSkills ? ["Skill"] : [])],
      allowedTools: [`mcp__${GATEWAY}`], // the gateway applies policy and approvals
      // The SDK wants a promise. It outlives no turn: the runtime closes a turn's cards when it ends, which answers no.
      canUseTool: (tool, input, { blockedPath }) => Effect.runPromise(permit(tool, input, blockedPath)),
      ...SETTINGS,
      // Policy tier (the user's own settings can't loosen it) plus the flag layer for what the tier would drop.
      ...settingsLayers(confined, o.hosts ?? [], files),
      // Only a sandboxed shell can be stopped by the sandbox, so only then is its refusal noted for the model.
      agents: HELPERS,
      hooks: { PreToolUse: [{ matcher: "Agent", hooks: [helperHook] }], ...(confined && { PostToolUse: [{ matcher: "Bash", hooks: [sandboxHook] }], PostToolUseFailure: [{ matcher: "Bash", hooks: [sandboxHook] }] }) },
      mcpServers: { [GATEWAY]: { type: "http", url: o.gatewayUrl, timeout: GATEWAY_TOOL_TIMEOUT_MS } }, // also the idle-abort floor
      strictMcpConfig: true,
      persistSession: false, // Zorel's context is the source of truth; resuming uses the checkpoint
      includePartialMessages: true,
      env: childEnv(o.configDir),
      // The SDK's own spawn (no shell, hidden window on Windows), keeping the pid for Settings › Processes. Not Effect's:
      // the SDK wants a Node child at once, and ends it itself (close).
      spawnClaudeCodeProcess: (s) => {
        const child = spawn(s.command, s.args, { cwd: s.cwd, env: s.env, signal: s.signal, stdio: ["pipe", "pipe", "ignore"], windowsHide: true })
        pid = child.pid
        return child as unknown as SpawnedProcess // a Node ChildProcess is what the SDK spawns itself
      }
    }
  }))

  // Single reader for the whole session; each turn installs a listener until its `result`. Closed under a turn, that
  // turn is told too.
  yield* Stream.runForEach(Stream.fromAsyncIterable(q, (e) => e), (m) => listener?.(m) ?? Effect.void).pipe(
    Effect.catchCause((cause) => Effect.sync(() => {
      ended = `Claude Code failed: ${reasonOf(Cause.squash(cause))}`
    })),
    Effect.ensuring(Effect.suspend(() => {
      ended ??= "Claude Code ended the session."
      return listener?.(undefined) ?? Effect.void
    })),
    Effect.forkIn(scope)
  )
  yield* Scope.addFinalizer(scope, Effect.andThen(Queue.end(box), Effect.sync(() => q.close())))

  const turn: EngineSession["turn"] = (input) =>
    Stream.callback<EngineEvent>((out) => {
      const finished = Deferred.makeUnsafe<void>()
      const finish = Deferred.succeed(finished, undefined)
      let sent = false // the CLI has this turn's message: from here on Stop must reach it
      const emit = (events: ReadonlyArray<EngineEvent>) => Queue.offerAll(out, events)
      return Effect.gen(function* () {
        if (ended) return yield* new CliFailed({ message: ended })
        // Same session, new turn: follow the effort and the model if they changed.
        const nextEffort = input.effort ?? null
        if (nextEffort !== effort) {
          yield* attempt(() => q.applyFlagSettings({ effortLevel: nextEffort }))
          effort = nextEffort
        }
        const next = splitModel(input.model).model
        if (next !== model) {
          yield* attempt(() => q.setModel(next))
          model = next
        }
        const parser = claudeParser()
        const steps = stepTracker(o.cwd)
        // Tokens so far in this turn: each assistant message carries its model call's usage, summed as they come (a
        // reply's token limit reads it; the turn's `done` still reports the CLI's own total).
        const sofar = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
        // The helpers' part of it: the CLI's total leaves it out, so `done` adds it.
        // shortcut: priced as the turn's own model, so a little high; per model if someone needs the exact figure.
        const helped = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
        // One API response comes as one assistant message per content block, all with the same id and usage: it is
        // one model call (counted once).
        const seen = new Set<string>()
        const usageOf = (m: SDKMessage): EngineEvent[] => {
          if (m.type !== "assistant" || !m.message.usage) return []
          const u = m.message.usage
          const id = typeof m.message.id === "string" ? m.message.id : ""
          if (id && seen.has(id)) return []
          if (id) seen.add(id)
          const n = (k: (typeof USAGE_KEYS)[number]) => u[k] ?? 0
          const call = { inputTokens: n("input_tokens") + n("cache_creation_input_tokens") + n("cache_read_input_tokens"), outputTokens: n("output_tokens"), cachedTokens: n("cache_read_input_tokens") }
          const helper = helperOf(m) !== undefined
          for (const k of ["inputTokens", "outputTokens", "cachedTokens"] as const) {
            sofar[k] += call[k]
            if (helper) helped[k] += call[k]
          }
          // A helper's call says nothing of how full the agent's own context is.
          return [...(helper ? [] : [{ type: "call" as const, usage: call }]), { type: "usage", usage: { ...sofar } }]
        }
        const withHelped = (e: EngineEvent): EngineEvent =>
          e.type !== "done" ? e : { ...e, usage: { inputTokens: e.usage.inputTokens + helped.inputTokens, outputTokens: e.usage.outputTokens + helped.outputTokens, cachedTokens: (e.usage.cachedTokens ?? 0) + helped.cachedTokens } }
        // SDK messages are the CLI's stream-json lines. A helper's words and errors are its own: the agent reads its report.
        const line = (m: SDKMessage) => emit([...steps(m), ...(helperOf(m) ? [] : parser.line(JSON.stringify(m)).map(withHelped)), ...usageOf(m)])
        const segments: SDKMessage[] = [] // results of the steered turn's earlier segments (see steerGate)
        // After a segment fails its error is already the turn's: the rest is drained, not shown. Text from the steered
        // message arriving after the error would land on a turn the person already sees as failed, and the CLI's
        // remaining `result`s still have to be read so they don't end the next turn early.
        let failed = false
        limit = Effect.suspend(() => {
          retire = true
          const last = segments.pop()
          if (failed) return finish
          return Effect.andThen(last ? line(mergeResults(segments, last)) : emit([{ type: "error", message: "Claude Code stopped answering.", failure: { reason: "unavailable" } }]), finish) // none: nothing of this turn came through
        })
        listener = (m) => {
          if (!m) {
            gate.end()
            return Effect.andThen(emit(parser.end(null, ended ?? "")), finish)
          }
          const next = gate.see(m.type, consumedBy(m))
          if (next === "skip") return Effect.void
          const after = next === "finish" ? finish : Effect.void
          if (failed) return after
          if (m.type !== "result") return line(m)
          failed = failedResult(m)
          if (failed) return Effect.andThen(line(m), after)
          if (next !== "segment") return Effect.andThen(line(mergeResults(segments, m)), after)
          segments.push(m)
          return Effect.void
        }
        const own = crypto.randomUUID() // the CLI stamps this turn's frames with it
        const message = yield* userMessage(input.prompt, input.images, input.command)
        gate.begin(own)
        sent = true
        yield* Queue.offer(box, { ...message, uuid: own })
        yield* Deferred.await(finished)
        gate.end()
        limit = undefined
        listener = undefined
        if (retire) yield* shut("a steer was never answered")
      }).pipe(
        // Stopping mid-turn: interrupt Claude and wait for that turn's `result`, so it can't leak into the next one. A
        // steer the CLI hasn't taken yet survives the interrupt and would run as a turn of its own, unseen, and so would
        // a turn that doesn't stop in time: the session is closed then (Stop stops everything); the next turn opens a new one.
        Effect.onInterrupt(() =>
          Effect.gen(function* () {
            limit = undefined
            listener = (m) => {
              if (m) gate.consumed(consumedBy(m)) // one folded in before the stop is not an orphan
              return !m || m.type === "result" ? finish : Effect.void
            }
            yield* Queue.shutdown(out) // nobody reads it now, and an event waiting for room would hold the reading
            const stopped = !sent || Option.isSome(yield* Effect.timeoutOption(Effect.andThen(Effect.ignore(attempt(() => q.interrupt())), Deferred.await(finished)), INTERRUPT_GRACE_MS))
            const left = gate.abandon()
            gate.end()
            listener = undefined
            if (left || !stopped) yield* shut("stopped with work still waiting")
          })
        ),
        Effect.catch((e) => {
          listener = undefined
          return emit([{ type: "error", message: e.message, failure: classifyMessage(e.message) ?? { reason: "unavailable" } }])
        }),
        Effect.andThen(Queue.end(out))
      )
    }, { bufferSize: EVENT_BUFFER })

  // Real steering: the message goes into the running turn (priority "next": at the next tool boundary), so the
  // CLI answers it as part of that turn. False when no turn is running.
  const steer: NonNullable<EngineSession["steer"]> = (text) =>
    Effect.suspend(() => {
      const uuid = crypto.randomUUID()
      if (ended || !gate.accept(uuid)) return Effect.succeed(false)
      return Effect.as(Queue.offer(box, { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, priority: "next", uuid }), true)
    })

  return { turn, steer, alive: () => !ended, pid: () => pid, close } satisfies EngineSession
}, Effect.catch((e) => Effect.succeed(e.message)))

// Reads the subscription's limit windows on demand (Usage screen), through the SDK's /usage data. The SDK
// marks it experimental: any failure just means "no reading now" (the passive rate_limit_event remains).
const CLAUDE_WINDOWS = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet"] as const
// A Claude Code session that only answers control requests (usage, models); closed afterwards.
const withControl = <A>(configDir: string | undefined, read: (q: Query) => Promise<A>, cwd?: string) =>
  Effect.gen(function* () {
    const bin = which("claude")
    if (!bin) return yield* new CliFailed({ message: "claude isn't installed or isn't on the PATH." })
    // With a folder: that project's settings load too (its commands); without, none (limits, models).
    const settings = cwd ? { ...SETTINGS, cwd } : { settingSources: [] }
    const q = yield* Effect.acquireRelease(
      Effect.sync(() => query({ prompt: Stream.toAsyncIterable(Stream.never), options: { pathToClaudeCodeExecutable: bin, tools: [], persistSession: false, env: childEnv(configDir), ...settings } })),
      (q) => Effect.sync(() => q.close())
    )
    return yield* attempt(() => read(q))
  }).pipe(Effect.scoped, Effect.timeoutOrElse({ duration: "20 seconds", orElse: () => Effect.fail(new CliFailed({ message: "Claude Code didn't answer." })) }))

export const readClaudeLimits = (configDir: string | undefined) =>
  Effect.map(
    withControl(configDir, (q) => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })),
    (usage): AccountWindow[] => {
      const limits = usage.rate_limits
      if (!usage.rate_limits_available || !limits) return []
      const at = (iso: string | null) => (iso ? Date.parse(iso) : null)
      const windows: AccountWindow[] = []
      for (const id of CLAUDE_WINDOWS) {
        const w = limits[id]
        if (w?.utilization !== null && w?.utilization !== undefined) windows.push({ id, usedPercent: w.utilization, resetsAt: at(w.resets_at) })
      }
      for (const w of limits.model_scoped ?? []) if (w.utilization !== null) windows.push({ id: `model:${w.display_name}`, usedPercent: w.utilization, resetsAt: at(w.resets_at) })
      return windows
    }
  )

// The aliases this login offers ("opus" → "Opus 5.5"); "default" is left out, Zorel picks a model explicitly.
export const readClaudeModels = (configDir: string | undefined) =>
  Effect.map(withControl(configDir, (q) => q.supportedModels()), (models) => models.filter((m) => m.value !== "default").map((m): CliModel => ({ id: m.value, name: m.displayName, note: m.description })))

// The slash commands Claude Code offers in a folder (built-in and the user's, the project's and plugins').
// Commands Zorel does itself are left out: it compacts, switches models and measures context on its own terms.
export interface EngineCommand {
  readonly name: string
  readonly description: string
  readonly argumentHint: string | null
}
const ZOREL_HANDLES = new Set(["compact", "clear", "context", "cost", "model", "resume", "exit", "login", "logout", "config"])

// Read at most every 10 min per login and folder; a reading that failed isn't kept (the next look tries again) and
// offers none. One reading serves everyone who asks meanwhile, so it doesn't stop with the first of them.
export const makeClaudeCommands = Effect.gen(function* () {
  const stays = yield* staysRunning
  const read = yield* Cache.makeWith(
    (key: string) => {
      const [configDir, cwd] = JSON.parse(key) as [string | null, string]
      return Effect.map(withControl(configDir ?? undefined, (q) => q.supportedCommands(), cwd), (commands) =>
        commands.filter((c) => !ZOREL_HANDLES.has(c.name)).map((c): EngineCommand => ({ name: c.name, description: c.description ?? "", argumentHint: c.argumentHint || null }))
      )
    },
    { capacity: 200, timeToLive: (exit) => (Exit.isSuccess(exit) ? "10 minutes" : Duration.zero) }
  )
  return (configDir: string | undefined, cwd: string): Effect.Effect<ReadonlyArray<EngineCommand>> =>
    stays(Cache.get(read, JSON.stringify([configDir ?? null, cwd]))).pipe(
      Effect.catch((e) => Effect.as(Effect.logWarning("claude: couldn't read its commands", e.message), []))
    )
})

// The command a message runs, when it opens with one the CLI offers ("/review the auth module" → review).
export const commandOf = (text: string, commands: ReadonlyArray<EngineCommand>) => {
  const name = /^\/([\w:.-]+)(?=\s|$)/.exec(text.trimStart())?.[1]
  return name && commands.some((c) => c.name === name) ? name : undefined
}


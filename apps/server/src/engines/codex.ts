// Native Codex session (ARCHITECTURE §6, adapter `codex-app-server`): one `codex app-server` process
// per (chat, agent) speaking JSON-RPC over stdio, one thread kept across turns.
// Minimal hand-written client (D16 revised): only the methods and fields Zorel uses; unknown fields are
// ignored, so protocol changes elsewhere don't break us. Robustness:
// per-request timeouts, a dead process fails the turn, a line-size cap.
// Isolation: CODEX_HOME is a Zorel-owned folder, so the user's config.toml (MCP servers, AGENTS.md,
// memories) never reaches Zorel's agents (D8). Zorel never reads the login inside it.
import { Deferred, Effect, Exit, Fiber, Queue, Scope, Stream } from "effect"
import { mkdirSync } from "node:fs"
import type { Access, AccountWindow, FailureReason } from "@zorel/contracts"
import { basename, relative } from "node:path"
import { type CliModel, classifyMessage, CODEX_DISABLED, commandStep, type EngineEvent, type EngineFailure, type NativeStep, splitModel, STEP_DETAIL_MAX, STEP_TITLE_MAX, toMillis, type Usage } from "#server/engines"
import { dataFence } from "#server/engines/bwrap"
import { confinement, ensureReach, type Reach } from "#server/engines/fs-scope"
import { approvalFor, decideCommand, decideEdit } from "#server/engines/policy"
import { type Approver, asked, CliFailed, type EngineSession, EVENT_BUFFER, GATEWAY_TOOL_TIMEOUT_MS, INTERRUPT_GRACE_MS, type NativeApproval, prepared, type SessionTurnInput, withoutAppEnv } from "#server/engines/session"
import { type Json, openRpc, type Rpc, RpcError } from "#server/engines/rpc"
import { which } from "../cli/index"

// Access level → Codex sandbox and approval policy (ARCHITECTURE §9.2). The shell is on in the app-server:
// commands run in Codex's sandbox and what leaves it asks through Zorel.
const SANDBOX: Record<Access, string> = { workspace: "workspace-write", ask: "read-only", full: "danger-full-access" }
// "Ask first": untrusted asks before every command that isn't a known read, as the other engines ask for each one.
// On Windows Codex's own sandbox is experimental: below full access it reads only, and each write asks through Zorel.
export const sandboxFor = (access: Access, platform: string = process.platform) => (platform === "win32" && access === "workspace" ? SANDBOX.ask : SANDBOX[access])
// Below full access Codex asks Zorel before every command it doesn't trust (untrusted), and Zorel decides with the same
// rules as every other engine (policy.ts decideCommand / decideEdit): what they allow runs at once, the rest is the card.
// Before spec 035 FR-4.2, "workspace" was on-request, so Codex's model decided what to ask (a risky command ran unasked).
const APPROVAL: Record<Access, string> = { workspace: "untrusted", ask: "untrusted", full: "never" }
// A function, not a constant: engines.ts imports this module, so CODEX_DISABLED isn't ready at load time.
const appServerDisabled = () => CODEX_DISABLED.filter((f) => f !== "shell_tool" && f !== "unified_exec")

// Codex items as steps: a command or a file change starts with item/started and ends with item/completed.
export function codexStep(item: Json, cwd: string): NativeStep | undefined {
  const done = (s: unknown) => (s === "completed" ? "ok" : s === "declined" ? "refused" : s === "failed" ? "error" : "running") as NativeStep["status"]
  if (item?.type === "commandExecution")
    return { id: String(item.id), kind: "run", ...commandStep(String(item.command ?? "")), files: [], status: done(item.status), output: String(item.aggregatedOutput ?? "").slice(0, 4000) }
  if (item?.type === "fileChange") {
    // A move names where it goes too: the approval below checks both ends.
    const paths = (item.changes ?? []).flatMap((c: Json) => (c.kind?.move_path ? [c.path, c.kind.move_path] : [c.path]))
    const files = paths.map((p: Json) => relative(cwd, String(p)) || String(p))
    return { id: String(item.id), kind: "edit", title: `Edit ${files.map((f: string) => basename(f)).join(", ")}`.slice(0, STEP_TITLE_MAX), detail: files.join(", ").slice(0, STEP_DETAIL_MAX), files, status: done(item.status), output: "" }
  }
  return undefined
}

const REQUEST_TIMEOUT_MS = 60_000
const APP_SERVER = "codex app-server"
const HELLO = { clientInfo: { name: "zorel", title: "Zorel", version: "0.1.0" }, capabilities: null }

// codexErrorInfo (app-server protocol) → failover reason; content and request errors don't switch.
const CODEX_ERRORS: Record<string, FailureReason> = {
  usageLimitExceeded: "limit", rateLimitExceeded: "rate_limit", unauthorized: "auth",
  serverOverloaded: "unavailable", internalServerError: "unavailable", flexUnavailable: "unavailable",
  httpConnectionFailed: "network", responseStreamConnectionFailed: "network", responseStreamDisconnected: "network", responseTooManyFailedAttempts: "network"
}
const errorKey = (info: unknown) => (typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info)[0] : undefined)

// A window known by its length: Codex's 5-hour and weekly ones get the same ids as Claude's.
const windowId = (minutes: unknown) => (minutes === 300 ? "five_hour" : minutes === 10_080 ? "seven_day" : typeof minutes === "number" ? `${minutes}m` : "window")

// The windows of a rate-limit snapshot (primary, secondary).
export function windowsOf(snapshot: Json | undefined): AccountWindow[] {
  return [snapshot?.primary, snapshot?.secondary]
    .filter((w): w is Json => !!w && typeof w.usedPercent === "number")
    .map((w) => ({ id: windowId(w.windowDurationMins), usedPercent: w.usedPercent, resetsAt: typeof w.resetsAt === "number" ? toMillis(w.resetsAt) : null }))
}

export function codexFailure(error: Json | undefined, windows: ReadonlyArray<AccountWindow>): EngineFailure | undefined {
  const key = errorKey(error?.codexErrorInfo)
  const reason = key ? CODEX_ERRORS[key] : undefined
  // A limit comes back when the fullest window resets.
  const full = [...windows].sort((a, b) => b.usedPercent - a.usedPercent)[0]
  if (reason === "limit") return { reason, until: full?.resetsAt ?? Date.now() + 60 * 60_000 }
  if (reason) return { reason }
  return key ? undefined : classifyMessage(String(error?.message ?? ""))
}

const childEnv = (home: string) => {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(withoutAppEnv(process.env))) if (v !== undefined) env[k] = v
  env.CODEX_HOME = home
  return env
}

interface CodexSessionOptions {
  readonly model: string // "<provider>/<model>"; "default" uses Codex's default
  readonly system: string // stable context → developerInstructions
  readonly cwd: string
  readonly reach: Reach // the agent's own folder: Codex may write there too (its reads are barely narrowed: fs-scope.ts)
  readonly home: string // Zorel-owned CODEX_HOME for the account
  readonly gatewayUrl: string // this session's stable gateway URL (tools change per turn behind it)
  readonly access: Access
  readonly web: boolean
  readonly nativeSkills?: boolean
  readonly approve: Approver
  readonly command?: ReadonlyArray<string> // tests: a fake app-server instead of `codex`
}

// A request the turn goes on without: undefined when it fails.
const besides = (request: Effect.Effect<Json | undefined, RpcError>) => Effect.catch(request, (e) => Effect.as(Effect.logDebug("codex: went on without an answer", e.message), undefined))

const codexLoginHint = (home: string) => `Sign in to Zorel's Codex (once): run \`CODEX_HOME=${home} codex login\` in a terminal.`

// The session has a scope of its own, inside the caller's: closing it ends Codex and all it runs. A string: why it couldn't open.
export const openCodexSession = Effect.fnUntraced(
  function* (o: CodexSessionOptions) {
    const bin = o.command?.[0] ?? which("codex")
    if (!bin) return "codex isn't installed or isn't on the PATH."
    yield* prepared(() => {
      mkdirSync(o.cwd, { recursive: true })
      ensureReach(o.reach)
      mkdirSync(o.home, { recursive: true })
    })
    // Only the writes of fs-scope.ts's rules reach Codex (writable_roots; its own sandbox adds cwd and tmp). Of its reads
    // only Zorel's data folder is closed, and only on Linux with bubblewrap (bwrap.ts dataFence); the rest stay open.
    const box = confinement({ cwd: o.cwd, reach: o.reach, access: o.access })
    // Skills on this machine (~/.agents/skills…) are the person's, not Zorel's (D8): host discovery off unless the person lets Codex use its own.
    const args = o.command?.slice(1) ?? [
      "app-server", "-c", "project_doc_max_bytes=0", "-c", `web_search="${o.web ? "live" : "disabled"}"`,
      ...appServerDisabled().flatMap((f) => ["--disable", f]),
      // The person's skills only when they let Codex use its own (Settings › Skills).
      ...(o.nativeSkills ? [] : ["--disable", "skill_search", "--enable", "skip_host_skill_discovery"])
    ]
    const fence = o.access === "full" ? undefined : dataFence({ cwd: o.cwd, reach: o.reach, access: o.access, codexHome: o.home })

    // File changes waiting for approval: their paths come with item/started, the request only has the item id.
    const pendingFiles = new Map<string, ReadonlyArray<string>>()
    const decided = (request: NativeApproval) => Effect.map(asked(o.approve, request), (ok) => ({ decision: ok ? "accept" : "decline" }))
    const APPROVALS: Record<string, (p: Json) => Effect.Effect<Json>> = {
      "item/commandExecution/requestApproval": (p) => {
        const command = String(p.command ?? "")
        const cwd = String(p.cwd ?? o.cwd)
        // A network request always asks (as before); a command the shared rules allow runs without a card.
        if (!p.networkApprovalContext && decideCommand(o.access, command, cwd, sandboxFor(o.access) === SANDBOX.workspace) === "allow") return Effect.succeed({ decision: "accept" })
        return decided(approvalFor(p.networkApprovalContext ? "network" : "command", "shell", `Run ${command.slice(0, 200)}`, command, cwd))
      },
      "item/fileChange/requestApproval": (p) => {
        const files = pendingFiles.get(String(p.itemId)) ?? []
        if (files.length && files.every((f) => decideEdit(o.access, o.cwd, f, [o.reach.workDir], box.read.deny) === "allow")) return Effect.succeed({ decision: "accept" })
        return decided(approvalFor("edit", "apply_patch", `Edit ${files.join(", ") || "files"}`, { files, reason: p.reason ?? null }, o.cwd))
      }
    }

    let listener: ((method: string, params: Json) => Effect.Effect<unknown>) | undefined // the running turn's; between turns nothing is kept
    const scope = yield* Effect.flatMap(Effect.scope, Scope.fork)
    const close = Scope.close(scope, Exit.void)
    const rpc = yield* openRpc([...(fence ?? []), bin, ...args], {
      cwd: o.cwd,
      env: childEnv(o.home),
      name: APP_SERVER,
      timeoutMs: REQUEST_TIMEOUT_MS,
      onNotification: (method, params) => Effect.asVoid(listener?.(method, params) ?? Effect.void),
      onRequest: (method, params) => APPROVALS[method]?.(params) ?? Effect.succeed(undefined)
    }).pipe(Scope.provide(scope), Effect.tapError(() => close))

    const modelOf = (id: string) => {
      const m = splitModel(id).model
      return m === "default" ? undefined : m
    }
    // Reported by the first turn; a failed start (e.g. no login yet) makes the session dead, so the runtime
    // opens a fresh one next turn instead of repeating a stale failure.
    let startFailed = false
    // Handshake, account check and thread, once; every turn awaits it.
    const thread = yield* Effect.gen(function* () {
      yield* rpc.request("initialize", HELLO)
      yield* rpc.notify("initialized")
      const account = yield* rpc.request("account/read", {})
      if (!account?.account) return yield* new RpcError({ message: codexLoginHint(o.home) })
      // Codex finds skills on the machine (~/.agents/skills, the repo, its own); they're not Zorel's (D8).
      // Turned off in Zorel's CODEX_HOME config, never in the person's own.
      // With the person's OK (nativeSkills) they're turned back on.
      const listed = yield* besides(rpc.request("skills/list", { cwds: [o.cwd] }))
      for (const entry of listed?.data ?? [])
        for (const skill of entry.skills ?? [])
          if (skill.enabled !== !!o.nativeSkills) yield* besides(rpc.request("skills/config/write", { path: skill.path, enabled: !!o.nativeSkills }))
      const model = modelOf(o.model)
      const started = yield* rpc.request("thread/start", {
        ...(model && { model }),
        cwd: o.cwd,
        approvalPolicy: APPROVAL[o.access],
        sandbox: sandboxFor(o.access),
        ephemeral: true, // Zorel's context is the source of truth; resuming uses the checkpoint
        developerInstructions: o.system,
        config: {
          "mcp_servers.zorel.url": o.gatewayUrl,
          "mcp_servers.zorel.default_tools_approval_mode": "approve", // the gateway decides
          "mcp_servers.zorel.tool_timeout_sec": GATEWAY_TOOL_TIMEOUT_MS / 1000, // outlasts an approval card
          "sandbox_workspace_write.writable_roots": box.write
        }
      })
      if (!started?.thread?.id) return yield* new RpcError({ message: `${APP_SERVER} opened no thread.` })
      return String(started.thread.id)
    }).pipe(
      Effect.tapError(() => {
        startFailed = true
        return Effect.forkIn(rpc.kill, scope) // on its own: the turn is told why without waiting for the end
      }),
      Effect.forkIn(scope)
    )

    // Codex levels: "max" is its top one (xhigh); the others match.
    const effortOf = (e: SessionTurnInput["effort"]) => (e === "max" ? "xhigh" : (e ?? undefined))
    let active: { threadId: string; turnId: string } | undefined // the running turn, for steering
    let stopped: string | undefined // the last turn that was stopped: Codex may still speak of it when the next one runs

    const turn = (input: SessionTurnInput): Stream.Stream<EngineEvent> =>
      Stream.callback<EngineEvent>(
        (out) => {
          const emit = (e: EngineEvent) => Queue.offer(out, e)
          const finished = Deferred.makeUnsafe<void>()
          let threadId = ""
          let starting: Fiber.Fiber<Json | undefined, RpcError> | undefined // asked of Codex: from here on Stop must reach it
          let usage: Usage = { inputTokens: 0, outputTokens: 0 }
          let lastItem: string | undefined
          let limits: ReadonlyArray<AccountWindow> = []
          const readLimits = (snapshot: Json | undefined): Effect.Effect<unknown> => {
            const windows = windowsOf(snapshot)
            if (!windows.length) return Effect.void
            limits = windows
            return emit({ type: "limits", windows })
          }
          const onItem = (started: boolean) => (p: Json) => {
            const step = codexStep(p.item, o.cwd)
            if (p.item?.type === "fileChange") {
              if (started) pendingFiles.set(String(p.item.id), step?.files ?? [])
              else pendingFiles.delete(String(p.item.id))
            }
            return step ? emit({ type: "step", step: started ? { ...step, status: "running" } : step }) : Effect.void
          }
          // This thread's notifications; what isn't here is ignored.
          const ON: Record<string, (p: Json) => Effect.Effect<unknown>> = {
            "item/started": onItem(true),
            "item/completed": onItem(false),
            "item/agentMessage/delta": (p) => {
              if (typeof p.delta !== "string") return Effect.void
              const sep = lastItem && lastItem !== p.itemId ? "\n\n" : "" // separate messages around tool calls
              lastItem = p.itemId
              return emit({ type: "text", delta: sep + p.delta })
            },
            "thread/tokenUsage/updated": (p) => {
              // `last` is the model response that just ended, not the turn (Codex protocol TokenUsageInfo): the turn's usage
              // is their sum (before 2026-11-26 the turn kept only its last response's tokens).
              const last = p.tokenUsage?.last
              if (!last) return Effect.void
              const call = { inputTokens: last.inputTokens ?? 0, outputTokens: last.outputTokens ?? 0, cachedTokens: last.cachedInputTokens ?? 0 }
              usage = { inputTokens: usage.inputTokens + call.inputTokens, outputTokens: usage.outputTokens + call.outputTokens, cachedTokens: (usage.cachedTokens ?? 0) + call.cachedTokens }
              // The call (spec 035), then the tokens so far in this turn (a reply's token limit).
              return Queue.offerAll(out, [{ type: "call", usage: call }, { type: "usage", usage }])
            },
            "turn/completed": (p) => {
              const t = p.turn ?? {}
              const last: EngineEvent =
                t.status === "completed"
                  ? { type: "done", usage }
                  : { type: "error", message: t.error?.message ?? (t.status === "interrupted" ? "Codex interrupted the turn." : "Codex failed this turn."), failure: t.status === "interrupted" ? undefined : codexFailure(t.error, limits) }
              return Effect.andThen(emit(last), Deferred.succeed(finished, undefined))
            }
          }

          return Effect.gen(function* () {
            const opened = yield* Effect.result(Fiber.join(thread))
            if (opened._tag === "Failure") return yield* emit({ type: "error", message: opened.failure.message, failure: classifyMessage(opened.failure.message) ?? { reason: "unavailable" } })
            threadId = opened.success
            listener = (method, p) => {
              if (method === "account/rateLimits/updated") return readLimits(p.rateLimits) // account-wide, no threadId
              if (stopped && (p.turnId ?? p.turn?.id) === stopped) return Effect.void
              return (p.threadId === threadId ? ON[method]?.(p) : undefined) ?? Effect.void
            }
            // Current limits of the account, so a refused turn knows when it comes back (best effort).
            const now = yield* besides(rpc.request("account/rateLimits/read", {}, 5_000))
            yield* readLimits(now?.rateLimits)
            const model = modelOf(input.model)
            const effort = effortOf(input.effort)
            starting = yield* Effect.forkIn(
              rpc.request("turn/start", {
                threadId,
                input: [{ type: "text", text: input.prompt, text_elements: [] }, ...(input.images ?? []).map((f) => ({ type: "localImage", path: f.path }))],
                ...(model && { model }),
                ...(effort && { effort })
              }),
              scope
            )
            const started = yield* Effect.result(Fiber.join(starting))
            if (started._tag === "Failure") return yield* emit({ type: "error", message: started.failure.message, failure: classifyMessage(started.failure.message) })
            const turnId = started.success?.turn?.id
            if (turnId) active = { threadId, turnId }
            yield* Effect.raceFirst(
              Deferred.await(finished),
              Effect.flatMap(rpc.ended, (message) => emit({ type: "error", message, failure: { reason: "unavailable" } }))
            )
          }).pipe(
            // Stopping mid-turn: ask Codex to interrupt and wait for its turn/completed, so it can't leak into the next
            // one. A Codex that doesn't stop in time is closed: nothing an agent does goes on unseen.
            Effect.onInterrupt(() =>
              Effect.gen(function* () {
                listener = (method, p) => (method === "turn/completed" && p.threadId === threadId ? Deferred.succeed(finished, undefined) : Effect.void)
                yield* Queue.shutdown(out) // nobody reads it now, and an event waiting for room would hold the reading
                if (!starting) return
                const started = yield* besides(Fiber.join(starting))
                if (!started) return
                stopped = started.turn?.id
                yield* besides(rpc.request("turn/interrupt", { threadId, turnId: started.turn?.id }))
                yield* Effect.raceFirst(Deferred.await(finished), rpc.ended)
              }).pipe(Effect.timeoutOrElse({ duration: INTERRUPT_GRACE_MS, orElse: () => Effect.andThen(Effect.logWarning("codex: a stopped turn went on; closing its session"), close) }))
            ),
            Effect.ensuring(Effect.sync(() => {
              active = undefined
              listener = undefined
            })),
            Effect.andThen(Queue.end(out))
          )
        },
        { bufferSize: EVENT_BUFFER }
      )

    // Real steering: adds the text to the running turn (turn/steer checks it is still that turn).
    const steer = (text: string) =>
      Effect.suspend(() =>
        active
          ? Effect.map(Effect.result(rpc.request("turn/steer", { threadId: active.threadId, input: [{ type: "text", text, text_elements: [] }], expectedTurnId: active.turnId })), (r) => r._tag === "Success")
          : Effect.succeed(false)
      )

    return { turn, steer, alive: () => !rpc.exited() && !startFailed, pid: () => rpc.pid, close } satisfies EngineSession
  },
  Effect.catch((e) => Effect.succeed(e.message))
)

const READ_TIMEOUT_MS = 15_000

// A short-lived app-server on the account's CODEX_HOME for one read (limits, models); ended afterwards.
const withAppServer = <A>(home: string, command: ReadonlyArray<string> | undefined, read: (rpc: Rpc) => Effect.Effect<A, RpcError>) =>
  Effect.gen(function* () {
    const bin = command?.[0] ?? which("codex")
    if (!bin) return yield* new CliFailed({ message: "codex isn't installed or isn't on the PATH." })
    yield* prepared(() => mkdirSync(home, { recursive: true }))
    const rpc = yield* openRpc([bin, ...(command?.slice(1) ?? ["app-server"])], { cwd: home, env: childEnv(home), name: APP_SERVER, timeoutMs: READ_TIMEOUT_MS })
    yield* rpc.request("initialize", HELLO)
    yield* rpc.notify("initialized")
    return yield* read(rpc)
  }).pipe(Effect.scoped)

// The account's limit windows, on demand.
export const readCodexLimits = (home: string, command?: ReadonlyArray<string>) =>
  withAppServer(home, command, (rpc) => Effect.map(rpc.request("account/rateLimits/read", {}), (r) => windowsOf(r?.rateLimits)))

// The models this Codex login offers, with their display names.
export const readCodexModels = (home: string, command?: ReadonlyArray<string>) =>
  withAppServer(home, command, (rpc) =>
    Effect.map(rpc.request("model/list", {}), (r) =>
      ((r?.data ?? []) as Json[])
        .filter((m) => typeof m.model === "string" && !m.hidden)
        .map((m): CliModel => ({ id: m.model, name: typeof m.displayName === "string" ? m.displayName : m.model, note: typeof m.description === "string" ? m.description : "" }))
    )
  )

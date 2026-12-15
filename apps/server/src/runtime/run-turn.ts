// One turn: its routes tried in order (failover), each attempt's tools, context and engine stream, and its end saved.
import type { Access, FileChange, Step, Switch } from "@zorel/contracts"
import { ErrorCode, type WorkStep } from "@zorel/contracts/events"
import { Deferred, Effect, PubSub, Schedule, Stream } from "effect"
import { answerSetting } from "../chat-model.ts"
import { members, prepare, projectFor } from "../chat.ts"
import type { AccountRow, TurnRow } from "../db.ts"
import { engineLabel, type EngineFailure, type NativeStep, type Usage } from "../engines.ts"
import { permissionsOf } from "../permissions.ts"
import { ownedStore } from "../visibility.ts"
import { type AgentBudget, estimateOf, isLimited, periodStart, RESERVE_TURNS, release, releaseCount, reserve } from "./budget.ts"
import type { RuntimeCore } from "./core.ts"
import { agentBudgetKey, CONTINUE_PROMPT, ev, FAILOVER_KEY, parseAgentBudget, parseFailover, replyTiming, RETRY, resumePrompt, retryDelayMs, runawayGuard, SKIP_MS, STALL_MS, STEP_RESULT_CHARS, TEXT_BATCH, TURN_END_EVENT, worthContinuing, worthRetrying } from "./policy.ts"

export const makeTurnRunner = (rt: RuntimeCore) => {
  const { store, workspace, pricing, engines, accounts, dataDir, nameOf, turnAccess, passedIn, run } = rt
  // Takes the turn's estimate when the agent's budget for the period has room for it. The period's tokens are read,
  // then the check; if a turn ended meanwhile (its tokens are saved before its release) the reads repeat, so no end is missed.
  const reserveBudget = (agentId: string, turnId: string, budget: AgentBudget) =>
    Effect.gen(function* () {
      for (;;) {
        const seen = releaseCount()
        const spent = yield* store.agentTokensSince(agentId, periodStart(budget.period, Date.now()))
        const estimate = estimateOf(yield* store.recentTurnTokens(agentId, RESERVE_TURNS))
        if (releaseCount() === seen) return reserve(agentId, turnId, budget, spent, estimate)
      }
    })
  const runTurn = (row: TurnRow) =>
    Effect.gen(function* () {
      const chatId = row.chatId
      const chat = yield* store.chat(chatId)
      if (!chat) return yield* store.finishTurn(row.id, { state: "failed", error: ErrorCode.chatRemoved, messageId: null }).pipe(Effect.as(undefined))
      const team = yield* members(store, chat)
      const agent = team.find((a) => a.id === row.agentId)
      // Pinned: the chat's effort; automatic: this agent's own.
      const effort = answerSetting(chat, agent ?? chat).effort
      const acc = { text: "", error: undefined as string | undefined, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, steps: [] as Step[], saved: false, memoryIds: [] as ReadonlyArray<string> }
      const route = { model: row.model, accountId: row.accountId }
      const switches: Switch[] = []
      const timing = replyTiming()
      // Spec 035: the turn's model requests, timed here as the engine's events arrive (the stream batches them later).
      const calls: Array<{ model: string; accountId: string | null; startedAt: number; firstTokenAt: number | null; endedAt: number; usage: Usage }> = []
      // Workspace (§9.1): the project folder is the agents' cwd; a checkpoint before the turn and one after
      // give its diff and its undo.
      const project = projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined, row.agentId) // a worktree, when the chat or its agent has one
      const access: Access = turnAccess(agent, row)
      const cwd = workspace.cwdOf(chatId, project)
      const treeBefore = yield* workspace.snapshot(project)
      let markSeen: (at: number) => void = () => {}
      const save = (state: "completed" | "failed" | "interrupted", error: string | null) =>
        Effect.gen(function* () {
          if (acc.saved) return
          acc.saved = true
          if (passedIn(acc.steps)) acc.text = "" // zorel_pass: whatever it wrote around the call isn't a reply
          const treeAfter = treeBefore ? yield* workspace.snapshot(project) : null
          const changes: FileChange[] = treeBefore && treeAfter && chat.projectId ? yield* workspace.changes(chat.projectId, treeBefore, treeAfter) : []
          const cost = pricing.cost(route.model, acc.usage)
          // An engine that never told its requests apart: one estimated row for the whole turn.
          const rows = calls.length || !started.startedAt ? calls.map((c) => ({ ...c, estimated: false })) : [{ model: route.model, accountId: route.accountId, startedAt: started.startedAt, firstTokenAt: null, endedAt: Date.now(), usage: acc.usage, estimated: true }]
          const trees = treeBefore && treeAfter ? { treeBefore, treeAfter } : undefined
          // The turn's model calls, its reply and its end land together, or none of them does.
          const { message, turn } = yield* store.atomically(
            Effect.gen(function* () {
              yield* store.addModelCalls(rows.map((c, seq) => ({ turnId: row.id, seq, model: c.model, accountId: c.accountId, startedAt: c.startedAt, firstTokenAt: c.firstTokenAt, endedAt: c.endedAt, inputTokens: c.usage.inputTokens, outputTokens: c.usage.outputTokens, cachedTokens: c.usage.cachedTokens ?? 0, cost: pricing.cost(c.model, { cachedTokens: 0, ...c.usage }), estimated: c.estimated })))
              const message = yield* store.addMessage({
                chatId, role: "assistant", agentId: agent?.id ?? null, text: acc.text, model: route.model, error, steps: timing.steps(acc.steps, engineLabel(route.model), Date.now()), switches,
                turnId: row.id, changes, accountId: route.accountId, cost, inputTokens: acc.usage.inputTokens, outputTokens: acc.usage.outputTokens, outside: row.outside, roundOf: row.roundOf, memoryIds: acc.memoryIds,
                durationMs: started.startedAt ? Date.now() - started.startedAt : null
              })
              const turn = yield* store.finishTurn(row.id, { state, error, messageId: message.id, usage: acc.usage, cost, route: { ...route, switches }, ...(trees && { trees }) })
              return { message, turn }
            })
          )
          markSeen(message.at) // the session has everything up to its own reply
          yield* rt.publish(chatId, ev(TURN_END_EVENT[state], { turn, message }))
          yield* PubSub.publish(rt.finishedHub, { turnId: row.id, chatId, clientId: row.clientId, state, messageId: message.id, error, cost })
        })
      const started = yield* store.startTurn(row.id)
      yield* rt.publish(chatId, ev("turn-started", { turn: store.toTurn(started) }))
      // Put back in the queue by a restart (spec 047): the reply keeps what was saved, and the engine is told to go on
      // from it (a fresh session, the original request is history).
      let resume: string | undefined
      if (row.resumes > 0) {
        const saved = yield* store.stepRowsOf(row.id)
        resume = resumePrompt(saved, row.partialText)
        acc.text = row.partialText
        for (const s of saved) if (s.status !== "running" && s.status !== "waiting") acc.steps.push({ tool: s.tool ?? s.kind, args: s.args, status: s.status, result: s.output.slice(0, STEP_RESULT_CHARS), title: s.title, detail: s.detail, at: acc.text.length })
        yield* rt.publish(chatId, ev("resumed", { turnId: row.id }))
        yield* Effect.logInfo("resumed", { turnId: row.id, resumes: row.resumes })
      }
      // Over its month's tokens (UTC month): the agent doesn't start; the reply says so (raise it on its page).
      if (agent?.monthlyTokens) {
        const month = new Date()
        const since = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)
        if ((yield* store.agentTokensSince(agent.id, since)) >= agent.monthlyTokens) {
          yield* save("failed", ErrorCode.monthlyLimit)
          return undefined
        }
      }
      // Over its token budget for the period (a reservation of this turn's estimate): it doesn't start. Released at the end.
      const budget = agent ? parseAgentBudget(yield* store.preference(agentBudgetKey(agent.id))) : undefined
      if (agent && isLimited(budget) && !(yield* reserveBudget(agent.id, row.id, budget))) {
        yield* save("failed", ErrorCode.budgetLimit)
        return undefined
      }
      yield* rt.setStatus(chatId, "running", agent?.id ?? null, `${nameOf(agent)} is working`)

      // One attempt on one route: tools, context, engine stream. Returns the failure, if any.
      const attempt = (model: string, account: AccountRow | undefined, continuation?: string) =>
        Effect.gen(function* () {
          const attemptRow: TurnRow = { ...row, model, accountId: account?.id ?? null }
          const native = engines.hasSession?.(model) ?? false
          let acted = false
          let failure: EngineFailure | undefined
          // Liveness: any engine event or a settled approval counts as activity.
          let lastActivity = Date.now()
          // Text events seen on the engine's stream and those already out (appended and published): a tool's step waits
          // until the second catches up with the first (at most 400 ms). It first gives the stream a moment to be read:
          // an engine queues the words it wrote before the tool call, and the tool can start before they're pulled.
          let textSeen = 0
          let textOut = 0
          const settled = () =>
            new Promise<void>((resolve) => {
              const until = Date.now() + 400
              setTimeout(() => {
                const target = textSeen
                const check = () => (textOut >= target || Date.now() > until ? resolve() : setTimeout(check, 10))
                check()
              }, 10)
            })
          let approvalsWaiting = 0
          const stalled = yield* Deferred.make<void>()
          const runaway = yield* Deferred.make<string>()
          const guard = runawayGuard()
          const watch = (s: { kind: string; title: string; detail?: string; status: string; output: string }) => {
            const why = guard(s)
            if (why) Effect.runSync(Deferred.succeed(runaway, why))
          }
          yield* Effect.forkScoped(
            Effect.repeat(
              // A card of this turn still open (a native approval, or a Zorel tool's question/approval) is not a stall.
              Effect.suspend(() => (approvalsWaiting === 0 && Date.now() - lastActivity > STALL_MS
                ? Effect.flatMap(store.openApprovals(chatId), (open) => (open.some((a) => a.turnId === row.id) ? Effect.sync(() => {
                lastActivity = Date.now()
              }) : Deferred.succeed(stalled, undefined)))
                : Effect.void)),
              Schedule.spaced("15 seconds")
            )
          )
          // Native calls that need the person go to the approval card of this turn.
          const key = rt.sessionKey(attemptRow)
          rt.approvers.set(key, async (req) => {
            approvalsWaiting++
            try {
              const outcome = await run(rt.askApproval(chat, attemptRow, agent, undefined, req))
              return outcome === "approved" || outcome === "always"
            } finally {
              approvalsWaiting--
              lastActivity = Date.now()
            }
          })
          yield* Effect.addFinalizer(() => Effect.sync(() => rt.approvers.delete(key)))
          // Native steps (reads, edits, commands): persisted, published, and kept on the reply.
          const stepsById = new Map<string, WorkStep>()
          const startedAt = new Map<string, number>() // where the reply's text stood when each began
          const onStep = (n: NativeStep) =>
            Effect.gen(function* () {
              const started = stepsById.get(n.id)
              if (!started) {
                startedAt.set(n.id, acc.text.length)
                if (n.kind === "edit" || n.kind === "run") acted = true // failover won't repeat a turn that may have changed something
                const s = yield* store.addStep({ turnId: row.id, kind: n.kind, title: n.title, detail: n.detail, tool: n.kind, args: n.kind === "edit" && n.files.length ? n.files.join(", ") : n.detail || n.title, files: n.files, status: "running", ...(n.line !== undefined && { line: n.line }) })
                stepsById.set(n.id, s)
                yield* rt.publish(chatId, ev("step-started", { step: s }))
                if (n.status === "running") return
              }
              const s = stepsById.get(n.id)!
              if (n.status === "running") return
              const done = yield* store.finishStep(s, { status: n.status, output: n.output })
              yield* rt.publish(chatId, ev("step-finished", { step: done }))
              watch({ kind: n.kind, title: n.title, detail: n.detail, status: n.status, output: n.output })
              // Every step stays with the reply (reads and searches too), with enough of its output to review later.
              // The transcript keeps the command, not its summary.
              acc.steps.push({ tool: n.kind, args: n.kind === "edit" && n.files.length ? n.files.join(", ") : n.detail || n.title, status: n.status, result: n.output.slice(0, STEP_RESULT_CHARS), title: n.title, detail: n.detail, ...(done.durationMs != null && { ms: done.durationMs }), at: startedAt.get(n.id) ?? acc.text.length })
            })
          const opened = yield* Effect.promise(() =>
            rt.openTools(chat, attemptRow, agent, (s) => void acc.steps.push({ ...s, at: acc.text.length }), () => {
              acted = true
            }, native ? rt.gatewayOf(rt.sessionKey(attemptRow)) : undefined, (done) => watch({ kind: done.kind, title: done.title, detail: done.detail, status: done.status, output: done.output ?? "" }), settled)
          )
          yield* Effect.addFinalizer(() =>
            Effect.gen(function* () {
              opened.close()
              // Turn ended: its open requests become denials.
              for (const a of yield* store.openApprovals(chatId)) if (a.turnId === row.id) yield* rt.expire(chatId, a.id)
            })
          )
          const turn = yield* prepare(ownedStore(store, yield* rt.personOfTurn(chatId, row)), (yield* store.chat(chatId))!, agent, model, dataDir, opened.tools, cwd)
          if (continuation === undefined) acc.memoryIds = turn.shownMemoryIds ?? [] // the facts this reply carries (the memory scorecard)
          const nativeSkills = (yield* store.preference("nativeSkills")) === "1"
          const stream = yield* rt.engineStream(attemptRow, turn, account, effort, access, permissionsOf(agent).web, nativeSkills, permissionsOf(agent).hosts ?? [], (set) => {
            markSeen = set
          }, continuation, resume)
          let callStart = Date.now()
          let callFirst: number | null = null
          yield* stream.pipe(
            Stream.tap((e) =>
              Effect.sync(() => {
                const now = Date.now()
                lastActivity = now
                if (e.type === "text") textSeen++
                if (e.type === "call") {
                  calls.push({ model, accountId: account?.id ?? null, startedAt: callStart, firstTokenAt: callFirst, endedAt: now, usage: e.usage })
                  callStart = now
                  callFirst = null
                } else if (callFirst === null && (e.type === "text" || e.type === "thinking" || e.type === "step")) callFirst = now
              })
            ),
            Stream.interruptWhen(Deferred.await(stalled)),
            Stream.interruptWhen(Deferred.await(runaway)),
            Stream.withSpan("engine.run", { attributes: { model } }),
            Stream.groupedWithin(512, TEXT_BATCH),
            Stream.runForEach((batch) =>
              Effect.gen(function* () {
                let delta = ""
                let thought = "" // reasoning words in this batch, shown live (not saved: a reply keeps only its timing)
                let thinkingSeen = false
                let texts = 0 // text events in `delta`
                // The batch's text so far goes out before a step, so the step lands after it: in the live view and in
                // the step's `at` (else a step would come before words the agent wrote first).
                const flush = Effect.gen(function* () {
                  if (thinkingSeen) {
                    yield* rt.publish(chatId, ev("reasoning", { turnId: row.id, delta: thought }))
                    thought = ""
                    thinkingSeen = false
                  }
                  if (delta) {
                    if (!acc.text) yield* store.markFirstToken(row.id)
                    acc.text += delta
                    yield* rt.publish(chatId, ev("text", { turnId: row.id, delta }))
                    yield* store.savePartial(row.id, acc.text)
                    delta = ""
                  }
                  textOut += texts
                  texts = 0
                })
                for (const e of batch) {
                  if (e.type === "text") {
                    texts++
                    delta += e.delta
                    if (e.delta) timing.text(Date.now())
                  } else if (e.type === "thinking") {
                    timing.thinking(Date.now())
                    thinkingSeen = true
                    thought += e.delta ?? ""
                  }
                  else if (e.type === "done") acc.usage = { cachedTokens: 0, ...e.usage }
                  else if (e.type === "call") continue // timed in the tap above
                  else if (e.type === "usage") {
                    // Past the agent's limit for one reply: it stops here, with what it has (Continue goes on).
                    if (agent?.replyTokens && e.usage.inputTokens + e.usage.outputTokens > agent.replyTokens) yield* Deferred.succeed(runaway, ErrorCode.replyLimit)
                  }
                  else if (e.type === "limits") {
                    if (account) yield* accounts.observe(account.id, e.windows)
                  } else if (e.type === "step") {
                    yield* flush
                    timing.step(Date.now())
                    yield* onStep(e.step)
                  }
                  else {
                    acc.error = e.message
                    failure = e.failure
                  }
                }
                yield* flush
              })
            )
          )
          // A loop or a run of failures: the turn ends with why (not a provider failure, so no failover).
          if (yield* Deferred.isDone(runaway)) {
            acc.error = yield* Deferred.await(runaway)
            failure = undefined
            yield* rt.closeSession(key)
          } else if (yield* Deferred.isDone(stalled)) {
            acc.error = "The engine stopped responding."
            failure = { reason: "unavailable" }
            yield* rt.closeSession(key) // its process is gone or stuck: the next turn opens a fresh one
          }
          return { failure, acted }
        }).pipe(Effect.scoped)

      yield* Effect.gen(function* () {
        const routes = rt.routesOf(row, agent, parseFailover(yield* store.preference(FAILOVER_KEY)))
        const tried: string[] = []
        let actedAny = false
        for (let i = 0; i < routes.length; i++) {
          const r = routes[i]!
          const account = yield* accounts.resolve(r.model, r.accountId)
          const last = i === routes.length - 1
          // Held or recently failed: go straight to the next one (unless nothing else is left).
          const wait = rt.held(r.model, account)
          if (wait && !last) {
            const next = routes[i + 1]!
            const sw: Switch = { fromModel: r.model, fromAccountId: account?.id ?? r.accountId, toModel: next.model, toAccountId: next.accountId, reason: wait.reason, until: wait.until }
            switches.push(sw)
            yield* rt.publish(chatId, ev("failover", { turnId: row.id, switch: sw }))
            tried.push(`${r.model}: ${sw.reason}`)
            continue
          }
          route.model = r.model
          route.accountId = account?.id ?? r.accountId
          acc.error = undefined
          let result = yield* attempt(r.model, account)
          // The last route failed in passing and nothing was acted on: wait and try it again, the reply started over each time.
          // The session can go on where the reply stopped (spec 046): the continuation below, not a restart, handles it.
          const canContinue = (res: typeof result) => {
            const key = rt.sessionKey({ ...row, model: r.model, accountId: account?.id ?? null })
            return !!acc.error && !!res.failure && worthContinuing(res.failure.reason) && (!!acc.text || acc.steps.length > 0) && (last || res.acted) && (engines.hasSession?.(r.model) ?? false) && !!rt.sessions.get(key)?.session.alive()
          }
          for (let n = 0; last && acc.error && result.failure && !result.acted && !canContinue(result) && worthRetrying(result.failure.reason) && n < RETRY.max; n++) {
            yield* Effect.logInfo("retrying", { model: r.model, reason: result.failure.reason, attempt: n + 1 })
            acc.text = ""
            acc.steps.length = 0
            timing.reset()
            yield* store.savePartial(row.id, "")
            yield* Effect.sleep(retryDelayMs(n))
            acc.error = undefined
            result = yield* attempt(r.model, account)
          }
          // The connection dropped after the reply wrote or acted: ask the same session to go on, once. Text, steps and timing stay.
          let actedNow = result.acted
          if (canContinue(result)) {
            yield* Effect.logInfo("continuing", { model: r.model, reason: result.failure!.reason })
            yield* rt.publish(chatId, ev("continuing", { turnId: row.id }))
            acc.error = undefined
            result = yield* attempt(r.model, account, CONTINUE_PROMPT)
            actedNow ||= result.acted
          }
          const error = acc.error as string | undefined // set by the attempt's stream
          if (!error) return
          const f = result.failure
          actedAny ||= actedNow
          tried.push(`${r.model}: ${f?.reason ?? "error"} (${error.split("\n")[0]})`)
          if (!f || actedNow || last) break
          // Failed before acting, for a reason another route can avoid: remember it and move on.
          if (f.reason === "limit" && account) yield* accounts.hold(account.id, f.until ?? Date.now() + 60 * 60_000)
          // The default login at its limit is held until the reset, like an account; other failures, SKIP_MS.
          else yield* rt.setAside(rt.routeKey(r.model, account), { until: f.reason === "limit" ? (f.until ?? Date.now() + 60 * 60_000) : Date.now() + SKIP_MS, reason: f.reason })
          const next = routes[i + 1]!
          const sw: Switch = { fromModel: r.model, fromAccountId: route.accountId, toModel: next.model, toAccountId: next.accountId, reason: f.reason, until: f.reason === "limit" ? (f.until ?? null) : null }
          switches.push(sw)
          yield* rt.publish(chatId, ev("failover", { turnId: row.id, switch: sw }))
          yield* Effect.logInfo("failover", { from: r.model, to: next.model, reason: f.reason })
          acc.text = "" // nothing was acted on: the next route starts the reply over
          acc.steps.length = 0
          timing.reset()
          yield* store.savePartial(row.id, "")
        }
        // Several routes tried and all failed: say what happened on each.
        if (acc.error && tried.length > 1) acc.error = `${acc.error}\n\n${tried.join("\n")}`
        // Every route is at its usage limit: the chat continues by itself when the soonest one resets.
        // The routine tick sends the continuation; the chat shows it and can cancel it.
        if (acc.error && !actedAny) {
          const holds = yield* Effect.forEach(routes, (r) => Effect.map(accounts.resolve(r.model, r.accountId), (a) => rt.held(r.model, a)))
          const resets = holds.flatMap((h) => (h?.reason === "limit" ? [h.until] : []))
          if (resets.length === holds.length && resets.length) yield* store.setResumeAt(chatId, Math.min(...resets))
        }
      }).pipe(Effect.onExit((exit) => (exit._tag === "Failure" ? save("interrupted", acc.error ?? ErrorCode.interrupted) : Effect.void)))
      yield* save(acc.error ? "failed" : "completed", acc.error ?? null)
      return acc.error ? undefined : { text: acc.text, agent, team, passed: passedIn(acc.steps) }
    }).pipe(
      // After the save, so the tokens are counted before the reservation goes (no-op when none was taken).
      Effect.ensuring(Effect.sync(() => {
        if (row.agentId) release(row.agentId, row.id)
      })),
      Effect.withSpan("turn", { attributes: { chatId: row.chatId, turnId: row.id, agentId: row.agentId ?? "", model: row.model } }),
      Effect.annotateLogs({ chatId: row.chatId, turnId: row.id })
    )
  return { runTurn }
}
export type TurnRunner = ReturnType<typeof makeTurnRunner>

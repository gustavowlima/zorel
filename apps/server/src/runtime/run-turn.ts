// One turn: its routes tried in order (failover), each attempt's tools, context and engine stream, and its end saved.
import type { Access, Agent, FileChange, Step, Switch } from "@zorel/contracts"
import { ErrorCode, type WorkStep } from "@zorel/contracts/events"
import { Deferred, Effect, PubSub, Schedule, Stream } from "effect"
import { answerSetting } from "./chat-model"
import { members, prepare, projectFor } from "#server/memory/chat"
import type { AccountRow, TurnRow } from "../db"
import { engineLabel, type EngineFailure, type NativeStep, type Usage } from "../engines"
import { permissionsOf } from "#server/access/permissions"
import { personZone } from "#server/routines/time-profile"
import { accountOwner, ownedStore } from "#server/access/visibility"
import type { AgentBudget } from "./budget"
import type { RuntimeCore } from "./core"
import { CONTINUE_PROMPT, ev, FAILOVER_KEY, keptSteps, NOTHING_TO_REPORT, parseFailover, replyTiming, RETRY, resumePrompt, retryDelayMs, runawayGuard, seam, SKIP_MS, stalledAfter, STEP_RESULT_CHARS, TEXT_BATCH, totalOf, TURN_END_EVENT, worthContinuing, worthRetrying } from "./policy"

// shortcut: under this long the person is taken to be still looking at the chat; use the app's own presence when it says so.
const LONG_ANSWER_MS = 20_000

// The command or target a step shows, as the transcript and the store keep it: an edit names its files, any other step
// its detail, or its title when it has none.
const argsOf = (n: NativeStep): string => {
  if (n.kind === "edit" && n.files.length) return n.files.join(", ")
  return n.detail || n.title
}
// What one attempt on one route ended with: the engine's failure, if any, and whether it acted (changed something).
type Attempt = { failure: EngineFailure | undefined; acted: boolean }

export const makeTurnRunner = (rt: RuntimeCore) => {
  const { store, workspace, pricing, engines, accounts, dataDir, nameOf, turnAccess, passedIn, budgets } = rt
  // What the turn starts with. A restart or a pause put it back in the queue (spec 047): the reply keeps what was saved, and the
  // engine is told to go on from it (a fresh session, the original request is history). An agent over its token budget
  // for the period doesn't start: a refusal, and runTurn saves the failure. A budget is made only when it has tokens
  // (null or 0: none), so an agent without one takes no reservation; the reservation is released when the turn ends.
  const preflight = (row: TurnRow, agent: Agent | undefined, acc: { text: string; steps: Step[] }) =>
    Effect.gen(function* () {
      let resume: string | undefined
      if (row.resumes > 0) {
        const saved = yield* store.stepRowsOf(row.id)
        resume = resumePrompt(saved, row.partialText)
        acc.text = row.partialText
        acc.steps.push(...keptSteps(saved, acc.text.length))
        yield* rt.publish(row.chatId, ev("resumed", { turnId: row.id }))
        yield* Effect.logInfo("resumed", { turnId: row.id, resumes: row.resumes })
      }
      const tokens = agent?.tokenBudget ?? 0
      const budget: AgentBudget | undefined = agent && tokens > 0 ? { tokens, period: agent.budgetPeriod } : undefined
      if (!agent || !budget) return { resume, refused: false }
      return { resume, refused: !(yield* budgets.reserve(agent.id, row.id, budget)) }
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
      const acc = { text: "", error: undefined as string | undefined, steps: [] as Step[], saved: false, memoryIds: [] as ReadonlyArray<string> }
      const route = { model: row.model, accountId: row.accountId }
      const switches: Switch[] = []
      const timing = replyTiming()
      // Spec 035: the turn's model requests, timed here as the engine's events arrive (the stream batches them later).
      const calls: Array<{ model: string; accountId: string | null; startedAt: number; firstTokenAt: number | null; endedAt: number; usage: Usage }> = []
      const callRow = (c: (typeof calls)[number], seq: number, estimated: boolean) => ({ turnId: row.id, seq, model: c.model, accountId: c.accountId, startedAt: c.startedAt, firstTokenAt: c.firstTokenAt, endedAt: c.endedAt, inputTokens: c.usage.inputTokens, outputTokens: c.usage.outputTokens, cachedTokens: c.usage.cachedTokens ?? 0, cost: pricing.cost(c.model, { cachedTokens: 0, ...c.usage }), estimated })
      // Workspace (§9.1): the project folder is the agents' cwd; a checkpoint before the turn and one after
      // give its diff and its undo.
      const project = projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined, row.agentId) // a worktree, when the chat or its agent has one
      const access: Access = turnAccess(agent, row)
      const cwd = workspace.cwdOf(chatId, project)
      const resumed = row.resumes > 0
      // What each attempt spent: its engine's own total once it is done, until then the sum of its requests (a reply that is
      // stopped or cut never gets the total). `before`: what a resumed turn had spent when the pause cut it.
      // shortcut: an engine that reports no requests (ACP, the direct API) still counts nothing when stopped; report them there if it matters.
      const spent: Array<{ model: string; usage: Usage }> = []
      const before = resumed ? yield* store.modelCallsOf([row.id]) : []
      const priced = () => spent.map((s) => ({ ...s.usage, cost: pricing.cost(s.model, { cachedTokens: 0, ...s.usage }) }))
      const treeBefore = (resumed && row.treeBefore) || (yield* workspace.snapshot(project)) // a resumed turn's changes count from its first start
      let markSeen: (at: number) => void = () => {}
      const save = (state: "completed" | "failed" | "interrupted", error: string | null) =>
        Effect.gen(function* () {
          if (acc.saved) return
          acc.saved = true
          if (passedIn(acc.steps)) acc.text = "" // zorel_pass: whatever it wrote around the call isn't a reply
          const treeAfter = treeBefore ? yield* workspace.snapshot(project) : null
          const changes: FileChange[] = treeBefore && treeAfter && chat.projectId ? yield* workspace.changes(chat.projectId, treeBefore, treeAfter) : []
          const { cost, ...usage } = totalOf([...before, ...priced()])
          // An engine that never told its requests apart: one estimated row for the whole turn.
          const rows = calls.length || !started.startedAt ? calls.map((c) => ({ ...c, estimated: false })) : [{ model: route.model, accountId: route.accountId, startedAt: started.startedAt, firstTokenAt: null, endedAt: Date.now(), usage: totalOf(priced()), estimated: true }]
          const trees = treeBefore && treeAfter ? { treeBefore, treeAfter } : undefined
          // A routine run that has nothing to report (quiet): no reply is saved, and its prompt is hidden from the chat in
          // the same write. Only a completed turn can be quiet.
          const quiet = row.quiet && state === "completed" && acc.text.trim() === NOTHING_TO_REPORT
          // The turn's model calls, its reply and its end land together, or none of them does.
          const { message, turn } = yield* store.atomically(
            Effect.gen(function* () {
              yield* store.addModelCalls(rows.map((c, seq) => callRow(c, seq, c.estimated)))
              const message = quiet
                ? undefined
                : yield* store.addMessage({
                    chatId, role: "assistant", agentId: agent?.id ?? null, text: acc.text, model: route.model, error, steps: timing.steps(acc.steps, engineLabel(route.model), Date.now()), switches,
                    turnId: row.id, changes, accountId: route.accountId, cost, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, outside: row.outside, roundOf: row.roundOf, memoryIds: acc.memoryIds,
                    durationMs: started.startedAt ? Date.now() - started.startedAt : null
                  })
              if (quiet && row.promptId) yield* store.hideMessages([row.promptId])
              const turn = yield* store.finishTurn(row.id, { state, error, messageId: message?.id ?? null, usage, cost, route: { ...route, switches }, ...(trees && { trees }) })
              return { message, turn }
            })
          )
          markSeen(message?.at ?? Date.now()) // the session has everything up to its own reply
          yield* rt.publish(chatId, ev(TURN_END_EVENT[state], { turn, message: message ?? null }))
          yield* PubSub.publish(rt.finishedHub, { turnId: row.id, chatId, clientId: row.clientId, state, messageId: message?.id ?? null, error, cost, quiet })
          // Who asked may have put the phone away by now: it hears the answer is there. A task's report is announced where it
          // lands (chain.ts), a routine's by its delivery.
          const asked = state === "completed" && !quiet && row.depth === 0 && !row.automatic && !row.clientId?.startsWith("routine:") && chat.parentId === null
          if (!asked || Date.now() - (started.startedAt ?? Date.now()) < LONG_ANSWER_MS) return
          const owner = yield* accountOwner(store, chatId)
          if ((row.personId ?? owner) === owner) yield* rt.notify(chatId, "your-turn")
        })
      // What a teammate sent back for this turn (a task's question, answer or report) may have come in while this agent was
      // still writing its last reply, which would hide it: a session has everything up to its own reply. It is the newest
      // message from here on (spec 055).
      if (row.promptId && !row.quiet && !resumed) for (const id of [...(row.agentId ? yield* store.unreadReports({ messageId: row.promptId }, row.agentId) : []), row.promptId]) yield* store.bringMessage(id)
      const started = yield* store.startTurn(row.id, treeBefore)
      yield* rt.publish(chatId, ev("turn-started", { turn: store.toTurn(started) }))
      const { resume, refused } = yield* preflight(row, agent, acc)
      if (refused) {
        yield* rt.failed(row, { reason: "own_budget" })
        yield* save("failed", ErrorCode.budgetLimit)
        return undefined
      }
      yield* rt.setStatus(chatId, "running", agent?.id ?? null, `${nameOf(agent)} is working`)

      let ownStop: string | undefined // Zorel stopped the reply (a loop, its token limit): not a failure of the provider
      // One attempt on one route: tools, context, engine stream. Returns the failure, if any.
      const attempt = (model: string, account: AccountRow | undefined, continuation?: string) =>
        Effect.gen(function* () {
          const attemptRow: TurnRow = { ...row, model, accountId: account?.id ?? null }
          const native = engines.hasSession?.(model) ?? false
          let acted = false
          let failure: EngineFailure | undefined
          const mine: (typeof spent)[number] = { model, usage: totalOf([]) }
          spent.push(mine)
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
          const commands = new Set<string>() // the engine's own commands still running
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
              Effect.suspend(() => (approvalsWaiting === 0 && Date.now() - lastActivity > stalledAfter(commands.size)
                ? Effect.flatMap(store.openApprovals(chatId), (open) => (open.some((a) => a.turnId === row.id) ? Effect.sync(() => {
                lastActivity = Date.now()
              }) : Deferred.succeed(stalled, undefined)))
                : Effect.void)),
              Schedule.spaced("15 seconds")
            )
          )
          // Native calls that need the person go to the approval card of this turn.
          const key = rt.sessionKey(attemptRow)
          rt.approvers.set(key, (req) =>
            Effect.gen(function* () {
              // The person may have given the agent full access since this turn started: from then on it doesn't ask.
              if (agent && turnAccess(yield* store.agent(agent.id), row) === "full") return true
              approvalsWaiting++
              return yield* rt.askApproval(chat, attemptRow, agent, undefined, req).pipe(
                Effect.map((outcome) => outcome === "approved" || outcome === "always"),
                Effect.ensuring(Effect.sync(() => {
                  approvalsWaiting--
                }))
              )
            }).pipe(Effect.ensuring(Effect.sync(() => {
              lastActivity = Date.now()
            })))
          )
          yield* Effect.addFinalizer(() => Effect.sync(() => rt.approvers.delete(key)))
          // Native steps (reads, edits, commands): persisted, published, and kept on the reply.
          const stepsById = new Map<string, WorkStep>()
          const startedAt = new Map<string, number>() // where the reply's text stood when each began
          const onStep = (n: NativeStep) =>
            Effect.gen(function* () {
              if (n.kind === "run" && n.status === "running") commands.add(n.id)
              else commands.delete(n.id)
              const started = stepsById.get(n.id)
              if (!started) {
                startedAt.set(n.id, acc.text.length)
                if (n.kind === "edit" || n.kind === "run") acted = true // failover won't repeat a turn that may have changed something
                const s = yield* store.addStep({ turnId: row.id, kind: n.kind, title: n.title, detail: n.detail, tool: n.kind, args: argsOf(n), files: n.files, status: "running", ...(n.line !== undefined && { line: n.line }) })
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
              acc.steps.push({ tool: n.kind, args: argsOf(n), status: n.status, result: n.output.slice(0, STEP_RESULT_CHARS), title: n.title, detail: n.detail, ...(done.durationMs != null && { ms: done.durationMs }), at: startedAt.get(n.id) ?? acc.text.length })
            })
          const opened = yield* rt.openTools(chat, attemptRow, agent, (s) => void acc.steps.push({ ...s, at: acc.text.length }), () => {
            acted = true
          }, native ? rt.gatewayOf(rt.sessionKey(attemptRow)) : undefined, (done) => watch({ kind: done.kind, title: done.title, detail: done.detail, status: done.status, output: done.output ?? "" }), settled)
          yield* Effect.addFinalizer(() =>
            Effect.gen(function* () {
              opened.close()
              // Turn ended: its open requests become denials.
              for (const a of yield* store.openApprovals(chatId)) if (a.turnId === row.id) yield* rt.expire(chatId, a.id)
            })
          )
          const person = yield* rt.personOfTurn(chatId, row)
          const turn = yield* prepare(ownedStore(store, person), (yield* store.chat(chatId))!, agent, model, dataDir, opened.tools, cwd, row.followUp, yield* personZone(store, person), { called: row.waitId ? yield* rt.waitNote(row.waitId) : undefined, running: yield* rt.waitsText(chatId, row.agentId) })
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
                if (e.type === "usage") mine.usage = e.usage // the engine's own count so far, its helpers' requests included
                if (e.type === "call") {
                  calls.push({ model, accountId: account?.id ?? null, startedAt: callStart, firstTokenAt: callFirst, endedAt: now, usage: e.usage })
                  mine.usage = totalOf([mine.usage, e.usage])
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
                    if (resumed && acc.text === row.partialText) delta = seam(acc.text, delta) + delta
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
                  else if (e.type === "done") mine.usage = e.usage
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
            ownStop = acc.error === ErrorCode.replyLimit ? "reply_limit" : "loop"
            yield* rt.closeSession(key)
          } else if (yield* Deferred.isDone(stalled)) {
            acc.error = "The engine stopped responding."
            failure = { reason: "unavailable" }
            yield* rt.closeSession(key) // its process is gone or stuck: the next turn opens a fresh one
          }
          return { failure, acted }
        }).pipe(Effect.scoped)

      // Whether the same session can go on from a failed attempt (spec 046). Each part is named, so the reason reads off the code.
      const canContinue = (model: string, account: AccountRow | undefined, last: boolean, res: Attempt) => {
        const key = rt.sessionKey({ ...row, model, accountId: account?.id ?? null })
        const mendable = !!acc.error && !!res.failure && worthContinuing(res.failure.reason) // a failure a continuation can mend
        const replyStarted = !!acc.text || acc.steps.length > 0 // there is text or steps to go on from
        const noFailoverLeft = last || res.acted // no route after this one, or it acted: failover would not repeat the turn
        const sessionKept = (engines.hasSession?.(model) ?? false) && !!rt.sessions.get(key)?.session.alive()
        return mendable && replyStarted && noFailoverLeft && sessionKept
      }
      // The connection dropped after the reply wrote or acted: ask the same session to go on, once. Text, steps and timing stay.
      const continueAfterDrop = (model: string, account: AccountRow | undefined, last: boolean, res: Attempt) =>
        Effect.gen(function* () {
          if (!canContinue(model, account, last, res)) return res
          yield* Effect.logInfo("continuing", { model, reason: res.failure!.reason })
          yield* rt.publish(chatId, ev("continuing", { turnId: row.id }))
          acc.error = undefined
          return yield* attempt(model, account, CONTINUE_PROMPT)
        })

      yield* Effect.gen(function* () {
        const routes = rt.routesOf(row, agent, parseFailover(yield* store.preference(FAILOVER_KEY)))
        const tried: string[] = []
        let actedAny = false
        let failure: EngineFailure | undefined // the last one
        // Nothing was acted on: the next attempt starts the reply over.
        const startOver = Effect.suspend(() => {
          acc.text = ""
          acc.steps.length = 0
          timing.reset()
          return store.savePartial(row.id, "")
        })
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
          // "Not signed in" is believed at once only when the account's CLI says so too. Its login may not have been
          // readable for a moment (a slow keychain at start, a token being renewed): then it's tried once more, afresh.
          if (acc.error && account && result.failure?.reason === "auth" && !result.acted) {
            const signedOut = yield* accounts.signedOut(account.id)
            yield* Effect.logInfo("sign-in refused", { model: r.model, accountId: account.id, signedOut })
            if (!signedOut) {
              yield* rt.closeSession(rt.sessionKey({ ...row, model: r.model, accountId: account.id }))
              yield* startOver
              acc.error = undefined
              result = yield* attempt(r.model, account)
            }
          }
          // The last route failed in passing and nothing was acted on: wait and try it again, the reply started over each time.
          // The session can go on where the reply stopped (spec 046): the continuation below, not a restart, handles it.
          for (let n = 0; last && acc.error && result.failure && !result.acted && !canContinue(r.model, account, last, result) && worthRetrying(result.failure.reason) && n < RETRY.max; n++) {
            yield* Effect.logInfo("retrying", { model: r.model, reason: result.failure.reason, attempt: n + 1 })
            yield* startOver
            yield* Effect.sleep(retryDelayMs(n))
            acc.error = undefined
            result = yield* attempt(r.model, account)
          }
          const beforeContinue = result
          result = yield* continueAfterDrop(r.model, account, last, beforeContinue)
          const actedNow = beforeContinue.acted || result.acted
          const error = acc.error as string | undefined // set by the attempt's stream
          if (!error) return
          const f = result.failure
          failure = f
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
          yield* startOver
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
        if (acc.error) {
          const free = yield* Effect.forEach(routes, (r) => Effect.map(accounts.resolve(r.model, r.accountId), (a) => (r.model === route.model && (a?.id ?? r.accountId) === route.accountId ? failure?.until : undefined) ?? rt.held(r.model, a)?.until ?? 0))
          const until = Math.min(...free) // 0: a route can answer now
          yield* rt.failed(row, { reason: ownStop ?? failure?.reason ?? "error", ...((until || routes.length > 1) && { until }) })
        }
      }).pipe(Effect.onExit((exit) => {
        if (exit._tag === "Success") return Effect.sync(() => void rt.ending.add(row.id))
        // Cut by the pause: no reply yet, the turn goes on at Resume. What it already spent counts.
        if (rt.cut.has(row.id)) return store.addModelCalls(calls.map((c, seq) => callRow(c, seq, false)))
        return save("interrupted", acc.error ?? ErrorCode.interrupted)
      }))
      yield* save(acc.error ? "failed" : "completed", acc.error ?? null)
      return acc.error ? undefined : { text: acc.text, agent, team, passed: passedIn(acc.steps), followUp: row.followUp }
    }).pipe(
      // After the save, so the tokens are counted before the reservation goes (no-op when none was taken).
      Effect.ensuring(row.agentId ? budgets.release(row.agentId, row.id) : Effect.void),
      Effect.withSpan("turn", { attributes: { chatId: row.chatId, turnId: row.id, agentId: row.agentId ?? "", model: row.model } }),
      Effect.annotateLogs({ chatId: row.chatId, turnId: row.id })
    )
  return { runTurn }
}
export type TurnRunner = ReturnType<typeof makeTurnRunner>

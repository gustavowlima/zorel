// The per-chat worker (spec 016) and what it runs by: routing a turn to its agent (router.ts), where a turn may edit
// (worktrees), the global and per-chat limits, pause, quiet-time learning, and boot recovery.
import type { Agent } from "@zorel/contracts"
import { ErrorCode } from "@zorel/contracts/events"
import { Deferred, Effect, Exit, Fiber, PubSub, Schedule } from "effect"
import { join } from "node:path"
import { activeMembers } from "#server/agents/agent-teams"
import { answerSetting } from "./chat-model"
import { ask, consolidate, members, projectFor } from "#server/memory/chat"
import { handleOf } from "#server/memory/context"
import type { TurnRow } from "../db"
import { reachOf } from "#server/access/permissions"
import { parseRoute, ROUTER_MESSAGES, routerModel, routerPrompt } from "./router"
import type { RuntimeCore } from "./core"
import { CUT_MIDWAY, cutMidway, ev, keptSteps, MAX_PER_CHAT_KEY, MAX_RUNNING_KEY, parseMaxPerChat, parseMaxRunning, QUIET_AFTER, quietly, resumable, totalOf, WAITING_SLOT } from "./policy"

const PAUSED_KEY = "paused"

export const makeWorker = (rt: RuntimeCore) =>
  Effect.gen(function* () {
    const { store, dataDir, services, workers, running, runsOf, atWork, inBackground, nameOf, turnAccess, writers } = rt
    // ---------- routing (router.ts) ----------
    // A turn marked to route: one cheap call picks who answers; the turn goes to that agent (the lead on any failure).
    // The queued agent keeps the turn (route cleared, so it isn't routed again).
    const keepAgent = (row: TurnRow, why = "routing failed") => store.retargetTurn(row.id, { agentId: row.agentId!, model: row.model, accountId: row.accountId, routeNote: `fallback: ${why}` })
    const routeTurn = (row: TurnRow) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(row.chatId)
        if (!chat) return yield* keepAgent(row, "chat gone")
        const members_ = yield* members(store, chat)
        // An @team call routes among that team's members in the chat; a team deleted meanwhile keeps the queued agent.
        const called = row.routeTeamId ? (yield* store.teams()).find((t) => t.id === row.routeTeamId) : undefined
        if (row.routeTeamId && !called) return yield* keepAgent(row, "team gone")
        const team = called ? activeMembers(called, members_) : members_
        const recent = yield* store.recentMessages(chat.id, ROUTER_MESSAGES + 1)
        const servers = yield* store.mcpServersFor(chat.projectId, yield* rt.personOfTurn(chat.id, row)) // the connectors of whoever asked
        const text = recent.at(-1)?.role === "user" ? recent.at(-1)!.text : ""
        yield* rt.setStatus(chat.id, "running", row.agentId, "")
        const answer = yield* ask(routerModel(chat.model), routerPrompt(team, recent.slice(0, -1), text, (a) => reachOf(a, servers))).pipe(
          Effect.provide(services),
          Effect.timeoutOption("20 seconds"),
          Effect.map((o) => (o._tag === "Some" ? o.value.text : "")),
          Effect.catchCause(() => Effect.succeed(""))
        )
        const picked = parseRoute(answer, team)
        const agent = picked?.agent ?? team[0]
        if (!agent) return yield* keepAgent(row, "no one to pick")
        const setting = answerSetting(chat, agent)
        const reason = called ? [called.name, picked?.reason].filter(Boolean).join(" · ") : picked?.reason
        // An unreadable answer falls back to the lead: the note says so, so the trace tells a pick from a fallback.
        const next = yield* store.retargetTurn(row.id, { agentId: agent.id, model: setting.model, accountId: setting.accountId, routeNote: picked ? reason || "picked" : "fallback: unreadable answer" })
        if (next.state === "queued") yield* rt.publish(chat.id, ev("handoff", { turnId: row.id, from: null, to: [agent.id], via: "route", ...(reason && { reason }) }))
        return next
      })

    // ---------- per-chat worker ----------
    // One per chat with queued turns (spec 016). It starts every queued turn it can, a person's messages before
    // hand-offs, oldest first: at most one per agent (a later turn of a busy agent waits, so each agent's turns keep their
    // order), within the chat's limit (maxPerChat) and the global one (maxRunning, turns at work). Then it waits for a turn
    // to end or for something new (a kick) and looks again. A turn that ends saves its reply and queues its hand-offs
    // (chain) on its own, while the others go on. With one agent per chat this is the old one-turn-at-a-time loop.
    const worker = (chatId: string): Effect.Effect<void> =>
      Effect.gen(function* () {
        const self = workers.get(chatId)!
        const runs = runsOf(chatId)
        let last: { text: string; agent: Agent | undefined; followUp: boolean } | undefined
        const { routing } = self // routed turns whose agent is being picked (router.ts), off the queue's path
        let failed: string | null | undefined // the last turn to end failed: its agent (the chat rests "failed", not idle)
        // A turn's own fiber (Stop interrupts it) under a supervisor that, whatever happened, chains its hand-offs and
        // wakes the worker.
        const start = (row: TurnRow) =>
          Effect.gen(function* () {
            const fiber = yield* Effect.forkDetach(rt.runTurn(row))
            runs.set(row.id, { agentId: row.agentId, fiber })
            yield* Effect.forkDetach(
              Effect.gen(function* () {
                const exit = yield* Fiber.await(fiber)
                const done = Exit.isSuccess(exit) ? exit.value : undefined
                const edited = writers.delete(row.id)
                rt.ending.delete(row.id)
                const held = rt.cut.delete(row.id) && (yield* putBack(row.id))
                if (!held && Exit.hasInterrupts(exit)) yield* stopOpening(row.id)
                last = done
                failed = (yield* store.turnRow(row.id))?.state === "failed" ? (row.agentId ?? null) : undefined
                // Still in runs while the copy is checked and removed: the agent's next turn waits for that, so it never
                // starts in a copy that is being deleted. The parts that waited for this folder join then too, before
                // whoever asked for them goes on.
                yield* reclaimCopy(chatId, row.agentId, row.id, runs).pipe(quietly("copy check", chatId), Effect.andThen(edited ? rt.joinReady : Effect.void), Effect.ensuring(Effect.sync(() => runs.delete(row.id))))
                yield* rt.clearStatus(chatId, row.agentId)
                if (!held) yield* rt.chain(row, done) // also when it failed: a hand-off waiting on it must not wait forever
              }).pipe(Effect.ensuring(Effect.suspend(() => Effect.andThen(wake(self), freeSlots))))
            )
          })
        while (true) {
          self.kicked = false
          const signal = self.signal
          const busy = new Set([...runs.values()].map((r) => r.agentId ?? "-"))
          const queued = yield* store.queuedTurns(chatId)
          let blocked = false // a queued turn waits only for the global limit
          let elsewhere = false // a queued turn waits for a writer, maybe of another chat: any turn's end wakes this worker
          for (const turn of queued) {
            if (limits.paused) break // it stays queued until resume
            if (limits.maxPerChat > 0 && runs.size >= limits.maxPerChat) break
            if (full()) {
              blocked = true
              break
            }
            // Routed turns learn their agent first (one cheap call, up to 20 s), so the one-per-agent rule sees the real
            // one. The call runs on its own: the chat's other queued turns start meanwhile, and its end wakes the worker.
            if (turn.route) {
              if (!routing.has(turn.id)) {
                routing.add(turn.id)
                yield* Effect.forkDetach(routeTurn(turn).pipe(Effect.catchCause(() => keepAgent(turn)), quietly("routing", chatId), Effect.ensuring(Effect.suspend(() => {
                  routing.delete(turn.id)
                  return wake(self)
                }))))
              }
              continue
            }
            const row = turn
            const key = row.agentId ?? "-"
            if (busy.has(key)) continue
            busy.add(key)
            if (!(yield* placed(row, runs))) {
              elsewhere = true // waits for a writer in its folder (placed says so)
              continue
            }
            if (limits.paused) {
              writers.delete(row.id) // paused while its folder was made ready: it doesn't start, so it edits nothing
              break
            }
            if ((yield* store.turnRow(row.id))?.state !== "queued") {
              writers.delete(row.id) // stopped meanwhile
              continue
            }
            yield* start(row)
          }
          if (elsewhere && !runs.size) inFolderLine.add(chatId)
          else inFolderLine.delete(chatId)
          if (!runs.size && !routing.size && !elsewhere) {
            if (self.kicked) continue
            if (blocked) {
              // Nothing of this chat at work and no place free: it waits in line, as a whole chat did before.
              if (!waitingSlot.includes(chatId)) waitingSlot.push(chatId)
              yield* rt.setStatus(chatId, "running", null, WAITING_SLOT)
              workers.delete(chatId)
              return
            }
            break
          }
          if (!self.kicked) yield* Deferred.await(signal)
          self.signal = yield* Deferred.make<void>()
        }
        // Paused with turns left: nothing here is over, so nothing is reported. Resume starts them (at once, if it came meanwhile).
        if (limits.paused && (yield* store.queuedTurns(chatId)).length) {
          yield* rt.setStatus(chatId, "idle", null, "")
          workers.delete(chatId)
          return limits.paused ? undefined : yield* ensureWorker(chatId)
        }
        yield* rt.reportTask(chatId, last)
        workers.delete(chatId)
        // A turn queued while it was closing (an answer to its question) woke a worker already past its queue.
        if (self.kicked && (yield* store.queuedTurns(chatId)).length) return yield* ensureWorker(chatId)
        // A failed last turn leaves the chat "failed" (the sidebar says so) until its next turn starts.
        yield* rt.setStatus(chatId, failed === undefined ? "idle" : "failed", failed ?? null, "")
        yield* inBackground(consolidate(chatId, "window", (saved) => rt.remembered(chatId, saved)).pipe(Effect.provide(services), quietly("consolidation", chatId)))
        yield* learnWhenQuiet(chatId)
        if (last) yield* rt.followUp(chatId, last.text) // not after a failure or a Stop
      }).pipe(Effect.ensuring(Effect.suspend(() => {
        if (!running.get(chatId)?.size) running.delete(chatId)
        return freeSlots
      })))
    // Where a turn may work (spec 016). An agent that may edit on its own (Workspace or Full) in a folder another of this
    // chat's turns is editing right now moves to a git worktree of its own (folder + branch), kept for its next turns in
    // this chat until the person merges or discards it; where there's no git, it waits for that turn (false). Asking
    // agents (each edit approved) and readers work alongside. A task (spec 060) also counts the other tasks at work in that
    // folder, whatever chat asked for them: its copy starts from the folder as it is and is joined by the server (parts.ts).
    const placed = (row: TurnRow, runs: ReadonlyMap<string, { agentId: string | null }>) =>
      Effect.gen(function* () {
        const projectId = (yield* store.chat(row.chatId))?.projectId
        return projectId ? yield* rt.inProject(projectId, place(row, projectId, runs)) : true
      })
    const place = (row: TurnRow, projectId: string, runs: ReadonlyMap<string, { agentId: string | null }>) =>
      Effect.gen(function* () {
        const [chat, project] = [yield* store.chat(row.chatId), yield* store.project(projectId)]
        if (!chat || !project?.path) return true
        const agent = (yield* members(store, chat)).find((a) => a.id === row.agentId)
        const access = turnAccess(agent, row)
        const copy = row.agentId ? chat.agentWorktrees[row.agentId] : undefined
        if (row.agentId && copy?.ready) yield* store.setAgentWorktree(chat.id, row.agentId, { ...copy, ready: false }) // its agent goes on: not done yet
        if (access !== "workspace" && access !== "full") return true
        const folder = projectFor(chat, project, row.agentId)!.path!
        const edits = (path: string) => writers.set(row.id, { folder: path, chatId: chat.id, parentId: chat.parentId, agentId: row.agentId })
        const holder = [...writers].find(([id, w]) => w.folder === folder && (runs.has(id) || (chat.parentId !== null && w.parentId !== null)))?.[1]
        if (!holder) {
          edits(folder)
          return true
        }
        const other = nameOf(holder.agentId ? yield* store.agent(holder.agentId) : undefined)
        const own = agent && (yield* rt.git.isRoot(folder))
          ? yield* Effect.suspend(() => {
              const handle = handleOf(agent)
              const wt = { path: join(dataDir, "worktrees", project.id, `${chat.id}-${handle}`), branch: `zorel/${chat.id.slice(0, 8)}-${handle}` }
              const made = rt.git.addWorktree(folder, wt.path, wt.branch)
              if (chat.parentId === null) return Effect.as(made, wt)
              // Not filled, it would lack what isn't committed yet: it goes, and the turn waits.
              const filled = rt.workspace.fillCopy(project, wt.path).pipe(Effect.onError(() => Effect.ignore(rt.git.discardWorktree(folder, wt.path, wt.branch))))
              return Effect.map(Effect.andThen(made, filled), (base) => ({ ...wt, base }))
            }).pipe(Effect.tapError((e) => Effect.logWarning("agent worktree not created; the turn waits", { chatId: chat.id, agentId: agent.id, error: String(e) })), Effect.option)
          : undefined
        if (own?._tag === "Some" && agent) {
          yield* store.setAgentWorktree(chat.id, agent.id, own.value)
          edits(own.value.path)
          yield* rt.publish(chat.id, ev("worktree", { agentId: agent.id, worktree: own.value }))
          return true
        }
        yield* rt.setStatus(chat.id, "running", row.agentId, `${nameOf(agent)} waits for ${other} to finish editing`)
        return false
      })
    // A turn ended in its own copy (spec 016) with nothing in it: the copy and its branch go, so the agent's next turn
    // works in the project folder again and the card for the copy clears. A copy holding a file or a commit stays until
    // the person merges or discards it. Not while another of this agent's turns in the chat still runs (the ending turn,
    // still in runs, is not counted).
    const reclaimCopy = (chatId: string, agentId: string | null, turnId: string, runs: ReadonlyMap<string, { agentId: string | null }>) =>
      Effect.gen(function* () {
        if (!agentId || [...runs].some(([id, r]) => id !== turnId && r.agentId === agentId)) return
        const chat = yield* store.chat(chatId)
        const wt = chat?.agentWorktrees[agentId]
        const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
        if (!chat || !wt || !project?.path) return
        if (yield* rt.waitsIn(chatId, wt.path)) return // a command it left there still runs; its agent is called back, and this looks again then
        const repo = project.path
        // A task's copy started with what the project hadn't committed: it holds work when it isn't like that any more.
        const holds = wt.base === undefined ? yield* rt.git.copyHoldsWork(repo, wt.path, wt.branch) : (yield* rt.workspace.snapshot({ ...project, path: wt.path })) !== wt.base
        if (holds) return
        const removed = yield* rt.git.discardWorktree(repo, wt.path, wt.branch).pipe(
          Effect.as(true),
          Effect.tapError((e) => Effect.logWarning("empty agent worktree not removed", { chatId, agentId, error: String(e) })),
          Effect.orElseSucceed(() => false)
        )
        if (!removed) return // still on the record: the card stays and the next turn keeps working there
        yield* store.setAgentWorktree(chat.id, agentId, null)
        yield* rt.publish(chatId, ev("worktree-removed", { agentId }))
      })
    const wake = (w: { kicked: boolean; signal: Deferred.Deferred<void> }) =>
      Effect.suspend(() => {
        w.kicked = true
        return Deferred.succeed(w.signal, undefined).pipe(Effect.asVoid)
      })

    // A chat that stays quiet for QUIET_AFTER learns from its latest messages (consolidate "quiet"), so a short chat
    // learns without waiting for its window to fill. Any new turn calls it off; the next idle schedules it again.
    // In memory: a start schedules them again for chats with unlearned messages (chatsToLearn).
    const quietTimers = new Map<string, Fiber.Fiber<void>>()
    const calmOff = (chatId: string) =>
      Effect.suspend(() => {
        const f = quietTimers.get(chatId)
        quietTimers.delete(chatId)
        return f ? Fiber.interrupt(f).pipe(Effect.asVoid) : Effect.void
      })
    const learnWhenQuiet = (chatId: string) =>
      Effect.gen(function* () {
        yield* calmOff(chatId)
        // A finished one stays in the map until the chat's next turn: interrupting it then is a no-op.
        quietTimers.set(chatId, yield* inBackground(Effect.sleep(QUIET_AFTER).pipe(Effect.andThen(consolidate(chatId, "quiet", (saved) => rt.remembered(chatId, saved)).pipe(Effect.provide(services), quietly("quiet consolidation", chatId))))))
      })

    const limits = { paused: (yield* store.preference(PAUSED_KEY)) === "1", maxRunning: 0, maxPerChat: 0 }
    // How many agents may be at work at once, across chats (Settings › General; 0 = no limit). A turn over the limit
    // stays queued; a chat with nothing at work waits in line, oldest first, until a turn ends (each agent is a CLI
    // process and spends from the subscription). maxPerChat caps one chat's agents at once (0 = no limit).
    limits.maxRunning = parseMaxRunning(yield* store.preference(MAX_RUNNING_KEY))
    limits.maxPerChat = parseMaxPerChat(yield* store.preference(MAX_PER_CHAT_KEY))
    const waitingSlot: string[] = []
    const inFolderLine = new Set<string>() // chats with nothing at work whose turn waits for another chat's to leave the folder
    const full = () => limits.maxRunning > 0 && atWork() >= limits.maxRunning
    const ensureWorker = (chatId: string): Effect.Effect<void> =>
      Effect.gen(function* () {
        if (limits.paused) return // the turn stays queued until resume
        const w = workers.get(chatId)
        if (w) return yield* wake(w)
        if (full()) {
          if (waitingSlot.includes(chatId)) return
          waitingSlot.push(chatId)
          return yield* rt.setStatus(chatId, "running", null, WAITING_SLOT)
        }
        const inLine = waitingSlot.indexOf(chatId)
        if (inLine >= 0) waitingSlot.splice(inLine, 1)
        workers.set(chatId, { kicked: false, signal: yield* Deferred.make<void>(), routing: new Set() })
        yield* calmOff(chatId)
        yield* Effect.forkDetach(worker(chatId))
      })
    // A place freed (a turn ended, or a limit went up): chats waiting in line start, oldest first, and every worker
    // looks again (one may have a turn waiting for a place).
    const freeSlots: Effect.Effect<void> = Effect.gen(function* () {
      if (limits.paused) return
      for (const w of workers.values()) yield* wake(w)
      while (waitingSlot.length && !full()) yield* ensureWorker(waitingSlot[0]!)
    })

    // Boot recovery: a `running` turn with no process goes back to the queue when that is provably safe (spec 047: under
    // RESUME_MAX resumes, no edit, run, tool or hand-off cut mid-flight); otherwise it becomes `interrupted` with the
    // partial text. Never repeats an uncertain side effect. A resumed turn starts through the worker like any queued one
    // (pause and limits apply). Run once every part is in place (it chains and starts workers).
    const recover = Effect.gen(function* () {
      const cut: string[] = [] // chats whose reply ended here, newest first: a task's before the one that gave it
      for (const row of yield* store.turnsIn("running")) {
        const saved = yield* store.stepRowsOf(row.id)
        if (resumable(row.resumes, saved)) {
          yield* store.requeueTurn(row.id)
          // Read-only steps cut mid-flight are redone by the resumed turn: drop the rows so none stays `running`.
          yield* store.dropOpenSteps(row.id)
          yield* Effect.logInfo("resuming turn after restart", { turnId: row.id, resumes: row.resumes + 1 })
          continue
        }
        const message = yield* store.addMessage({ chatId: row.chatId, role: "assistant", agentId: row.agentId, text: row.partialText, model: row.model, error: ErrorCode.serverRestarted, steps: [], turnId: row.id, outside: row.outside, roundOf: row.roundOf, inputTokens: 0, outputTokens: 0 })
        yield* store.finishTurn(row.id, { state: "interrupted", error: ErrorCode.serverRestarted, messageId: message.id })
        yield* rt.failed(row, { reason: "restarted" })
        cut.unshift(row.chatId)
        // A teammate's answer cut short still counts for its round: the asker wraps up instead of waiting forever.
        if (row.roundOf) yield* rt.chain(row, undefined)
      }
      yield* rt.joinReady // before any turn starts: nobody edits yet
      yield* rt.dropLostQuestions(true)
      for (const a of yield* store.openApprovals()) yield* store.resolveApproval(a.id, "expired", null, "expiry")
      yield* rt.recoverWaits // before any turn starts: one that goes on may leave a new command, which isn't one that was cut
      // A task cut with nothing left to go on: whoever gave it hears it ended. Not while a task of its own is still to come back to it.
      for (const chatId of new Set(cut)) if (!(yield* store.openTasks({ chatId })).length) yield* rt.reportTask(chatId, undefined)
      for (const chatId of new Set((yield* store.turnsIn("queued")).map((t) => t.chatId))) yield* ensureWorker(chatId)
      // Learning no longer waits for review: proposals left from before are kept now. And what the person said that no
      // learning read before the app closed gets its quiet learning (the timers lived in memory).
      const adopted = yield* store.adoptPending()
      if (adopted) yield* Effect.logInfo("kept the memories that were waiting for review", { adopted })
      for (const chatId of yield* store.chatsToLearn()) yield* learnWhenQuiet(chatId)
    })

    // A turn the pause cut goes back to the queue as it was, to go on at Resume (spec 047's resume). Unlike a crash, always:
    // the person asked for both, and a step cut midway is told to the agent as cut. False: it had already ended.
    // shortcut: it counts as one of the turn's RESUME_MAX, so after two pauses a crash leaves it interrupted, with Resume in the chat.
    const putBack = (turnId: string) =>
      Effect.gen(function* () {
        const row = yield* store.turnRow(turnId)
        if (row?.state === "queued") return true // cut before it started
        if (row?.state !== "running") return false
        for (const s of cutMidway(yield* store.stepsOf([turnId]))) yield* rt.publish(row.chatId, ev("step-finished", { step: yield* store.finishStep(s, { status: "refused", output: CUT_MIDWAY }) }))
        yield* store.dropOpenSteps(turnId)
        yield* store.requeueTurn(turnId)
        yield* rt.publish(row.chatId, ev("queued", { turn: store.toTurn((yield* store.turnRow(turnId))!) }))
        return true
      })
    // A reply that ends here without its own end, with what it had written and done.
    const endCut = (row: TurnRow) =>
      Effect.gen(function* () {
        const { cost, ...usage } = totalOf(yield* store.modelCallsOf([row.id])) // what it had spent when it was cut
        const message = yield* store.addMessage({ chatId: row.chatId, role: "assistant", agentId: row.agentId, text: row.partialText, model: row.model, error: ErrorCode.interrupted, steps: keptSteps(yield* store.stepRowsOf(row.id), row.partialText.length), turnId: row.id, outside: row.outside, roundOf: row.roundOf, cost, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens })
        const turn = yield* store.finishTurn(row.id, { state: "interrupted", error: ErrorCode.interrupted, messageId: message.id, usage, cost })
        yield* rt.publish(row.chatId, ev("interrupted", { turn, message }))
        yield* PubSub.publish(rt.finishedHub, { turnId: row.id, chatId: row.chatId, clientId: row.clientId, state: "interrupted", messageId: message.id, error: ErrorCode.interrupted, cost, quiet: false })
      })
    // Stop on a reply the pause holds.
    const stopHeld = (row: TurnRow) =>
      Effect.gen(function* () {
        yield* endCut(row)
        yield* rt.chain(row, undefined)
        if (!workers.has(row.chatId) && !(yield* store.queuedTurns(row.chatId)).length) yield* rt.reportTask(row.chatId, undefined)
      })
    // Stop on a reply that never started: it leaves the queue, and whoever waits for its end (a routine's run) hears it.
    const cancelQueued = (row: TurnRow) =>
      Effect.gen(function* () {
        workers.get(row.chatId)?.routing.delete(row.id) // the chat doesn't wait for a pick nobody needs
        const turn = yield* store.finishTurn(row.id, { state: "interrupted", error: ErrorCode.cancelled, messageId: null })
        yield* rt.publish(row.chatId, ev("interrupted", { turn, message: null }))
        yield* PubSub.publish(rt.finishedHub, { turnId: row.id, chatId: row.chatId, clientId: row.clientId, state: "interrupted", messageId: null, error: ErrorCode.cancelled, cost: null, quiet: false })
        yield* rt.answerQuestion(row.id, undefined)
      })
    const held = (row: TurnRow) => row.state === "queued" && row.resumes > 0
    // Stop came while the turn was still opening (its checkpoint, its budget), before it saves its own end: left as it
    // is, a queued one would start again.
    const stopOpening = (turnId: string) =>
      Effect.gen(function* () {
        const row = yield* store.turnRow(turnId)
        if (row?.state === "running" || (row && held(row))) yield* endCut(row)
        else if (row?.state === "queued") yield* cancelQueued(row)
      })

    // Stop: one reply, or the chat's hand-offs and every reply at work.
    const interrupt = (chatId: string, turnId?: string) =>
      Effect.gen(function* () {
        // One reply: that turn stops (or, still queued, never starts); the others go on.
        if (turnId) {
          const run = running.get(chatId)?.get(turnId)
          if (run) return yield* Fiber.interrupt(run.fiber)
          const queued = (yield* store.queuedTurns(chatId)).find((t) => t.id === turnId)
          if (queued && held(queued)) return yield* stopHeld(queued)
          if (queued) {
            yield* cancelQueued(queued)
            yield* nothingWaits(chatId)
          }
          return
        }
        // Your messages already sent (depth 0) stay queued and run next: Stop only drops the hand-offs agents queued, and a
        // turn whose agent is being picked. With nothing at work and the chat waiting for a free slot, or for another to
        // leave the folder, what waits is what Stop is for. A turn still opening is stopped with the ones at work.
        const inLine = inFolderLine.delete(chatId) || waitingSlot.includes(chatId)
        const opening = running.get(chatId)
        const picking = workers.get(chatId)?.routing
        for (const t of (yield* store.queuedTurns(chatId)).filter((t) => !opening?.has(t.id) && (t.depth > 0 || inLine || held(t) || picking?.has(t.id)))) {
          if (held(t)) {
            yield* stopHeld(t)
            continue
          }
          yield* cancelQueued(t)
        }
        for (const run of [...(running.get(chatId)?.values() ?? [])]) yield* Fiber.interrupt(run.fiber)
        yield* nothingWaits(chatId)
      })
    // After a Stop: the worker looks again, or a chat in line for a free slot with nothing left to run leaves it. Either
    // way whoever asked for its work hears it ended.
    const nothingWaits = (chatId: string) =>
      Effect.gen(function* () {
        const at = workers.get(chatId)
        if (at) return yield* wake(at)
        const place = waitingSlot.indexOf(chatId)
        if (place < 0 || (yield* store.queuedTurns(chatId)).length) return
        waitingSlot.splice(place, 1)
        yield* rt.setStatus(chatId, "idle", null, "")
        yield* rt.reportTask(chatId, undefined)
      })
    const setMaxRunning = (max: number) =>
      Effect.gen(function* () {
        limits.maxRunning = Math.max(0, Math.floor(max))
        yield* store.setPreference(MAX_RUNNING_KEY, String(limits.maxRunning))
        yield* freeSlots // a higher limit lets the ones in line start now
      })
    const setMaxPerChat = (max: number) =>
      Effect.gen(function* () {
        limits.maxPerChat = Math.max(0, Math.floor(max))
        yield* store.setPreference(MAX_PER_CHAT_KEY, String(limits.maxPerChat))
        yield* freeSlots // a higher cap lets a chat's waiting agents start now
      })
    // Pause everything: running turns stop and go back to the queue, new ones wait there too, routines don't fire. Resume
    // starts them all: a cut one goes on from where it stopped, in the same turn, so whoever waits for it still does.
    const setPaused = (next: boolean) => Effect.andThen(store.setPreference(PAUSED_KEY, next ? "1" : "0"), hold(next))
    const hold = (next: boolean) =>
      Effect.gen(function* () {
        limits.paused = next
        if (next) {
          const cut = [...running.values()].flatMap((runs) => [...runs]).filter(([id]) => !rt.ending.has(id))
          for (const [id] of cut) rt.cut.add(id)
          yield* Fiber.interruptAll(cut.map(([, run]) => run.fiber))
        } else for (const chatId of new Set((yield* store.turnsIn("queued")).map((t) => t.chatId))) yield* ensureWorker(chatId)
      })
    // Zorel is closing (an update, a restart): what runs is cut as a pause cuts it, without the pause being kept, so the
    // next start goes on with it by itself. Before anything else closes: an engine closed under a turn would fail it.
    const holdForClose = Effect.suspend(() => {
      if (!running.size) return Effect.void
      const quiet = Effect.suspend(() => ([...running.values()].some((runs) => runs.size) ? Effect.fail("busy" as const) : Effect.void))
      return Effect.andThen(hold(true), quiet.pipe(Effect.retry(Schedule.spaced("50 millis"))))
    }).pipe(Effect.timeout("10 seconds"), Effect.catchCause((cause) => Effect.logWarning("closing: not every turn was put back in the queue", cause)))
    return { ensureWorker, recover, holdForClose, interrupt, setMaxRunning, setMaxPerChat, setPaused, paused: () => limits.paused }
  })
export type Worker = Effect.Success<ReturnType<typeof makeWorker>>

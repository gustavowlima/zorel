// Turn runtime (ARCHITECTURE §5): per-chat queue in the database, one turn at a time, live events per chat.
// The turn doesn't depend on the client: closing the tab stops nothing; reconnect = subscribe again (snapshot + events).
// Chaining: a reply that mentions another member queues that member's turn (see chain: repeats, stalls and the budget stop it).
// This file wires the parts (runtime/*.ts, turn-tools/*.ts) over one shared core and answers the public interface.
import { BunServices } from "@effect/platform-bun"
import { CONTINUE_PREFIX } from "@zorel/contracts"
import type { Turn } from "@zorel/contracts/events"
import { ChatNeedsAgent, ChatNotFound } from "@zorel/contracts/events"
import { Context, Effect, Layer, PubSub, Schedule, Stream } from "effect"
import { mapEarlierFacts, members } from "./memory/chat"
import type { Repository } from "./db"
import { Computers } from "./computer/computer"
import { Git } from "./git/git"
import { Procs } from "./workspace/procs"
import { Terminals } from "./workspace/terminals"
import { checksText, TASK_SHAPE } from "./runtime/tasks"
import { startVectors } from "./memory/vectors"
import { previewUrl } from "./workspace/preview"
import { listsChanged, tasksChanged } from "./lib/changes"
import { makeOpenTools } from "./turn-tools/open"
import { makeApprovals } from "./runtime/approvals"
import { makeChaining } from "./runtime/chain"
import { makeBudgets } from "./runtime/budget"
import { makeBase, type RuntimeCore, type Shared } from "./runtime/core"
import { makeEvents } from "./runtime/events"
import { makeFailover } from "./runtime/failover"
import { ev, quietly } from "./runtime/policy"
import { makePreviews } from "./runtime/previews"
import { makeQueue } from "./runtime/queue"
import { makeTurnRunner } from "./runtime/run-turn"
import { makeSessions } from "./runtime/sessions"
import type { RuntimeService } from "./runtime/types"
import { makeParts } from "./runtime/parts"
import { makeWatch } from "./runtime/watch"
import { makeWaits } from "./runtime/waits"
import { makeWorker } from "./runtime/worker"

/** How many of a chat's latest messages the opening snapshot carries; earlier ones come a page at a time. */
const SNAPSHOT_MESSAGES = 200

export { backupsOf, FAILOVER_KEY, MAX_AUTOMATIC_KEY, MAX_OPEN_TASKS_KEY, MAX_PER_CHAT_KEY, MAX_RUNNING_KEY, parseFailover, parseMaxAutomatic, parseMaxPerChat, parseMaxRunning, parseSessionMaxContext, quietly, readLimits, SESSION_MAX_CONTEXT_KEY, replyTiming, RETRY, retryDelayMs, runawayGuard, worthContinuing, worthRetrying } from "./runtime/policy"
export type { FinishedTurn, RunStepApproval, RuntimeService, SendInput } from "./runtime/types"

const makeRuntime = Effect.gen(function* () {
  const base = yield* makeBase
  // The core is filled part by part below; each part reads the others through it only when called, after this.
  const rt = base as RuntimeCore
  Object.assign(rt, yield* makeEvents(base))
  Object.assign(rt, yield* makeSessions(base))
  Object.assign(rt, yield* makeFailover(base))
  Object.assign(rt, { budgets: yield* makeBudgets(base) })
  Object.assign(rt, yield* makePreviews(base))
  Object.assign(rt, makeWaits(rt))
  const shared = {
    ...makeApprovals(rt),
    ...makeQueue(rt),
    ...makeChaining(rt),
    ...makeParts(rt),
    ...makeWatch(rt),
    ...makeTurnRunner(rt),
    openTools: makeOpenTools(rt),
    ...(yield* makeWorker(rt))
  } satisfies Shared
  Object.assign(rt, shared)
  const { store, dataDir, services, inBackground, running, sessions, closeSession, steering, steerKey, statuses, gone, hubs, hubOf, idle, waitsOf, speaker } = rt
  yield* rt.recover
  yield* Effect.addFinalizer(() => rt.holdForClose)

  // ---------- API ----------
  const service: RuntimeService = {
    startOwnTask: ({ origin, target, title, text, personId, taskId }) =>
      Effect.gen(function* () {
        const c = yield* rt.taskChat(origin, undefined, target, title, false)
        let id = taskId
        if (id === undefined) id = (yield* store.createTask({ chatId: origin.id, taskChatId: c.id, agentId: target.id, byAgentId: null, title })).id
        else if (!(yield* store.setTaskChat(id, c.id))) return yield* Effect.as(store.removeChat(c.id), id) // started by another request meanwhile
        yield* tasksChanged
        speaker.set(c.id, personId) // the task's turns speak for the person
        yield* rt.addUserMessage(c.id, [text, checksText(id, (yield* store.task(id))?.checks ?? []), TASK_SHAPE].filter(Boolean).join("\n\n"), undefined, false, personId)
        yield* rt.enqueueFor(c, text, null)
        return id
      }),
    liveSessions: () =>
      [...sessions.entries()].map(([key, live]) => {
        const [chatId = "", agentId = "-"] = key.split(":")
        return { key, chatId, agentId: agentId === "-" ? null : agentId, provider: live.provider, usedAt: live.used, pid: live.session.pid?.() }
      }),
    attachArtifactPorts: (ports) => {
      rt.artifactPorts.current = ports
      return () => {
        if (rt.artifactPorts.current === ports) rt.artifactPorts.current = undefined
      }
    },
    closeSession: (key) => (running.get(key.split(":")[0] ?? "")?.size ? Effect.void : closeSession(key)), // never under a running turn
    send: (input, opts) =>
      Effect.gen(function* () {
        const outside = opts?.outside === true
        const existing = yield* store.turnByClientId(input.clientId)
        if (existing) return { turnId: existing.id } // resending the same clientId doesn't duplicate
        let chat = yield* store.chat(input.chatId)
        if (!chat) return yield* new ChatNotFound({ chatId: input.chatId })
        if (!(yield* members(store, chat)).length) return yield* new ChatNeedsAgent({ chatId: chat.id }) // nothing answers anonymously
        if (opts?.personId) speaker.set(chat.id, opts.personId) // the turns this message starts speak for them
        // A model sent with the message is a pick for the whole chat: it pins the chat to that model.
        if (input.model && (input.model !== chat.model || !chat.modelPinned)) chat = (yield* store.updateChat(chat.id, { model: input.model, modelPinned: true }))!
        if (chat.title === "New chat" || chat.title === "Novo chat") chat = (yield* store.updateChat(chat.id, { title: input.text.replace(/\s+/g, " ").slice(0, 60) }))!
        if (chat.resumeAt && !input.clientId.startsWith("resume:")) yield* Effect.andThen(store.setResumeAt(chat.id, null), listsChanged("chats")) // you went on yourself
        const messageId = yield* rt.addUserMessage(chat.id, input.text, input.attachmentIds, outside, opts?.personId ?? null)
        // Spec 062: a person's message is a request; "go on" belongs to the one before it, and a routine's prompt to nobody's.
        const goesOn = input.clientId.startsWith("resume:") || input.clientId.startsWith(CONTINUE_PREFIX)
        const requestId = opts?.run ? null : ((goesOn ? yield* store.lastRequest(chat.id) : undefined) ?? messageId)
        // A routine run's prompt: its turn may end quiet, and then this message is hidden (the turn's promptId).
        const mark = opts?.run && { automatic: opts.run.automatic, quiet: opts.run.quiet, promptId: opts.run.quiet ? messageId : null, personId: opts.run.personId }
        return { turnId: yield* rt.enqueueFor(chat, input.text, input.clientId, outside, input.artifact, mark, requestId) }
      }),

    // "Send now". The message goes into a running reply when that reply is the recipient's own (the one named, or the
    // lead when no one is) and the engine takes it; the others named in it are queued. Otherwise it is queued as the
    // recipient's next turn: ahead of the hand-offs agents queued for one another (depth > 0), and nothing is stopped.
    // Stop is the only thing that interrupts a reply.
    steer: (chatId, text, attachmentIds, personId) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(chatId)
        if (!chat) return yield* new ChatNotFound({ chatId })
        const plan = yield* rt.recipientsOf(chat, text)
        // Only the recipients' replies are touched (spec 016): the other agents at work go on.
        const to = new Set(plan.targets.map((a) => a?.id ?? null))
        // Images can't join a running turn: with attachments the message goes as a turn of its own.
        const lives = attachmentIds?.length ? [] : [...to].flatMap((id) => steering.get(steerKey(chatId, id)) ?? [])
        const joined: Array<string | null> = []
        for (const live of lives) if (yield* live.steer(text)) joined.push(live.agentId)
        const messageId = yield* rt.addUserMessage(chatId, text, attachmentIds, false, personId ?? null) // it joins those running turns, or waits as the next turn
        yield* rt.enqueueRecipients(chat, plan, null, joined, false, undefined, undefined, messageId)
        return { joined: joined.length > 0 }
      }),

    interrupt: rt.interrupt,
    stopWait: (id) => rt.stopWait(id, "user"),
    dropWaits: rt.dropWaits,
    waitTail: rt.waitTail,
    remembered: rt.remembered,
    forget: (chatId) => Effect.forEach([...sessions.keys()].filter((k) => k.startsWith(`${chatId}:`)), closeSession, { discard: true }),
    // A reply that failed, was stopped or passed its limit: the same agent answers again (the chat's lead if it left
    // the chat or was archived), as a turn of its own after what's queued. The conversation is its context.
    preview: (chatId, input) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(chatId)
        if (!chat) return yield* new ChatNotFound({ chatId })
        const plan = yield* rt.planPreview(chat, input)
        if (typeof plan === "string") return { error: plan }
        const known = rt.runningPreview(plan)
        const r = known ? { port: known } : yield* rt.launchPreview(chat, plan)
        if ("error" in r) return { error: r.tail ? `${r.error}:\n${r.tail}` : r.error }
        return { url: previewUrl(r.port, undefined) }
      }),
    retry: (chatId, messageId) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(chatId)
        if (!chat) return yield* new ChatNotFound({ chatId })
        const m = yield* store.message(messageId)
        if (!m || m.chatId !== chatId || m.role !== "assistant" || !m.error) return
        const team = yield* members(store, chat)
        const who = team.find((a) => a.id === m.agentId) ?? team[0]
        const from = m.turnId ? yield* store.turnRow(m.turnId) : undefined
        // Its turn unknown (a reply an older restart cut): any text from outside in the chat narrows it.
        const outside = from ? from.outside : (yield* store.outsideIds(chatId)).size > 0
        yield* rt.queueTurn(chat, { who, clientId: null, depth: 0, outside, requestId: from?.requestId, ...(from && { personId: from.personId }) })
      }),
    goOn: rt.goOn,
    paused: rt.paused,
    setMaxRunning: rt.setMaxRunning,
    setMaxPerChat: rt.setMaxPerChat,
    setPaused: rt.setPaused,
    decide: rt.decide,
    requestApproval: rt.requestApproval,

    subscribeChat: (chatId) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const chat = yield* store.chat(chatId)
          if (!chat) return yield* new ChatNotFound({ chatId })
          // Subscribe before the snapshot: no event falls in the gap.
          const sub = yield* PubSub.subscribe(hubOf(chatId))
          const turns = yield* store.activeTurns(chatId)
          const begun = [] // running, or cut by the pause and waiting to go on
          for (const t of turns) {
            const row = yield* store.turnRow(t.id)
            if (row && (row.state === "running" || row.resumes > 0)) begun.push({ turnId: t.id, text: row.partialText })
          }
          const window = yield* store.messagesWindow(chatId, chat.summaryUntil, Number.MAX_SAFE_INTEGER, SNAPSHOT_MESSAGES + 1)
          const snapshot = {
            messages: window.slice(-SNAPSHOT_MESSAGES),
            ...(window.length > SNAPSHOT_MESSAGES && { hasOlder: true }),
            turns,
            partial: begun,
            steps: yield* store.stepsOf(begun.map((t) => t.turnId)),
            approvals: yield* store.openApprovals(chatId),
            decided: yield* store.decidedApprovals(chatId),
            status: { ...(statuses.get(chatId) ?? idle(chatId)), waits: yield* waitsOf(chatId) } // tasks outlive a restart
          }
          return Stream.concat(Stream.make(ev("snapshot", { snapshot })), Stream.fromSubscription(sub))
        })
      ),

    busy: (chatId) => statuses.get(chatId)?.state === "running",
    agentBusy: (chatId, agentId) => [...(running.get(chatId)?.values() ?? [])].some((r) => r.agentId === agentId),
    joinPart: rt.joinPart,

    release: (chatId) =>
      Effect.suspend(() => {
        const now = Date.now()
        for (const [id, at] of gone) if (now - at > 60 * 60_000) gone.delete(id)
        gone.set(chatId, now)
        statuses.delete(chatId)
        const h = hubs.get(chatId)
        hubs.delete(chatId)
        const sessionsGo = Effect.forEach([...sessions.keys()].filter((k) => k.startsWith(`${chatId}:`)), closeSession, { discard: true })
        const rest = Effect.andThen(Effect.andThen(sessionsGo, rt.dropWaits(chatId)), rt.dropLostQuestions(false)) // a task that asked this chat asks the person instead
        return h ? Effect.andThen(PubSub.shutdown(h), rest) : rest
      }),

    finished: Stream.unwrap(Effect.map(PubSub.subscribe(rt.finishedHub), Stream.fromSubscription)),

    subscribeStatus: Stream.unwrap(
      Effect.gen(function* () {
        const sub = yield* PubSub.subscribe(rt.statusHub)
        return Stream.concat(Stream.fromIterable([...statuses.values()]), Stream.fromSubscription(sub))
      })
    )
  }
  // Facts kept before the memory's map existed are filed on it in the background, a little after start.
  yield* inBackground(Effect.sleep("20 seconds").pipe(Effect.andThen(mapEarlierFacts()), Effect.provide(services), quietly("memory map backfill")))
  // Recall by meaning: the local model loads (and downloads once) in the background; turns never wait for it.
  if (process.env.NODE_ENV !== "test") yield* inBackground(startVectors(dataDir)) // tests never download it
  // The map sleeps once a day (and a little after start): orphan points go, twins merge. A failed night is logged and
  // the next one still comes (sleepMap dies on a database error, which would otherwise end the repeat).
  const sleep = store.sleepMap().pipe(Effect.catchCause((cause) => Effect.logWarning("memory map sleep failed", { cause: String(cause) })))
  yield* inBackground(Effect.sleep("1 minute").pipe(Effect.andThen(Effect.repeat(sleep, Schedule.spaced("1 day"))), Effect.ignore))
  return service
})

export class Runtime extends Context.Service<Runtime, RuntimeService>()("Runtime") {
  // It hands on the processes and the shells it was made with: the routes must see the same ones.
  static layer = Layer.effect(Runtime, makeRuntime).pipe(Layer.provideMerge(Layer.mergeAll(Procs.layer, Terminals.layer)), Layer.provide([Git.layer, Computers.layer, BunServices.layer]))
}

export type { Turn }
export type { Repository }

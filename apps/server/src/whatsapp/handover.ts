// Messages that arrived → the agent's turn. A contact who writes five lines in a row starts one turn; a person who answers from
// their phone ends it.
import { Effect, FiberMap, Layer, PubSub } from "effect"
import { NO_ACTOR } from "#server/access/access"
import { Store } from "#server/db"
import { atAutomaticCap } from "#server/routines/routines"
import { personZone } from "#server/routines/time-profile"
import { Runtime } from "#server/runtime"
import { openChat, stopWork } from "./given"
import { WhatsApp } from "./numbers"
import { FRESH_MS, isPaused, PACE, wakes } from "./rules"
import { arrived } from "./words"

const AT_ONCE = 50 // messages in one turn; what came before them the agent can read with its tool

export const WhatsAppChannel = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const whatsapp = yield* WhatsApp
    const waiting = yield* FiberMap.make<string>() // conversation → its burst, until the agent is told
    const since = new Map<string, number>() // conversation → when its burst began

    // The conversation as it is now, if its agent should answer in it.
    const open = (id: string) =>
      Effect.gen(function* () {
        const conversation = yield* store.whatsappConversation(id)
        const number = conversation && (yield* store.whatsappNumber(conversation.numberId))
        const agent = conversation?.agentId ? yield* store.agent(conversation.agentId) : undefined
        return conversation && number && agent && !agent.archivedAt && whatsapp.runs(number.ownerId) && !isPaused(conversation, Date.now()) ? { conversation, number, agent } : undefined
      })

    // `resumed`: the person asked for it, so what waits is answered however old, unless they answered it themselves.
    const tell = (id: string, resumed: boolean) =>
      Effect.gen(function* () {
        const untold = yield* store.untoldWhatsapp(id, AT_ONCE)
        if (resumed ? untold.at(-1)?.fromMe !== false : !wakes(untold, Date.now())) return
        for (;;) {
          const now = yield* open(id)
          if (!now) return
          const busy = now.conversation.chatId !== null && (yield* store.activeTurns(now.conversation.chatId)).length > 0
          if (!busy && !whatsapp.hearing(id) && !(yield* atAutomaticCap(store, now.agent.id, true))) break
          yield* Effect.sleep(PACE.busyMs)
        }
        // Read again after the wait: what came meanwhile goes along.
        const now = yield* open(id)
        const messages = yield* store.untoldWhatsapp(id, AT_ONCE)
        const last = messages.at(-1)
        if (!now || !last) return
        const { chatId } = now.conversation.chatId ? now.conversation : yield* openChat(store, now.conversation, now.agent, now.number.ownerId)
        const text = arrived(now.conversation, messages, yield* personZone(store, now.number.ownerId))
        yield* runtime.send({ chatId: chatId!, clientId: `whatsapp:${id}:${last.id}`, text }, { outside: true, personId: NO_ACTOR.id, run: { automatic: true, quiet: false, personId: NO_ACTOR.id } }).pipe(
          Effect.andThen(store.toldWhatsapp(id, messages)),
          Effect.andThen(whatsapp.moved(now.number.id)), // its chat may be new
          Effect.uninterruptible // a new message starts the wait over: it must not cut between the two
        )
      }).pipe(Effect.catchCause(() => Effect.logWarning("whatsapp: an agent couldn't be told of new messages"))) // never the cause: it can hold them

    const arm = (id: string, resumed = false) => {
      const now = Date.now()
      const began = since.get(id) ?? now
      since.set(id, began)
      const burst = Effect.sleep(resumed ? 0 : Math.max(0, Math.min(PACE.quietMs, began + PACE.burstMs - now))).pipe(Effect.andThen(Effect.sync(() => since.delete(id))), Effect.andThen(tell(id, resumed)))
      return Effect.asVoid(FiberMap.run(waiting, id, burst))
    }
    const stepAside = (id: string) =>
      Effect.gen(function* () {
        yield* FiberMap.remove(waiting, id)
        since.delete(id)
        yield* stopWork(store, runtime, (yield* store.whatsappConversation(id))?.chatId ?? null)
      })

    const arrivals = yield* PubSub.subscribe(whatsapp.arrivals)
    yield* Effect.forEach(yield* store.waitingOnWhatsapp(Date.now() - FRESH_MS), (id) => arm(id), { discard: true }) // what a restart left untold
    yield* PubSub.take(arrivals).pipe(
      Effect.flatMap((a) => (a.from === "person" ? stepAside(a.conversationId) : arm(a.conversationId, a.from === "resumed"))),
      Effect.catchCause(() => Effect.logWarning("whatsapp: a new message wasn't handled")),
      Effect.forever,
      Effect.forkScoped
    )
  })
)

// Messages to WhatsApp: one at a time per number, slowly, with "typing…" before each. Everything that could forbid one is asked
// again right before it leaves: the wait, or a card, may have taken long.
import { Effect, Random, Semaphore } from "effect"
import type { Repository } from "#server/db"
import { localDate } from "#server/routines/routine-runs"
import { personZone } from "#server/routines/time-profile"
import type { WhatsAppConversationRow, WhatsAppNumberRow } from "../repo/whatsapp"
import type { Link } from "./program"
import { countOn, PACE, type Refusal, refusalOf } from "./rules"

export interface Outgoing {
  readonly conversationId: string
  readonly agentId: string
  readonly text: string
  /** Asked last: whether what let this message go still holds. */
  readonly holds: Effect.Effect<boolean>
}
/** `unconfirmed`: nobody knows if it left. It is never sent again by itself. */
export type Sent = "sent" | "failed" | "unconfirmed" | { readonly refused: Refusal }
interface Ready { readonly conversation: WhatsAppConversationRow; readonly number: WhatsAppNumberRow; readonly link: Link; readonly day: string }

const newId = () => `3EB0${Buffer.from(crypto.getRandomValues(new Uint8Array(9))).toString("hex").toUpperCase()}` // the shape of WhatsApp Web's own

export const makeOutgoing = (store: Repository, runs: (personId: string) => boolean, linkOf: (numberId: string) => Link | undefined) => {
  const lanes = new Map<string, { readonly turn: Semaphore.Semaphore; lastAt: number }>()
  const laneOf = (id: string) => lanes.get(id) ?? lanes.set(id, { turn: Semaphore.makeUnsafe(1), lastAt: 0 }).get(id)!

  const check = (conversationId: string, agentId: string): Effect.Effect<{ readonly refused: Refusal } | Ready> =>
    Effect.gen(function* () {
      const conversation = yield* store.whatsappConversation(conversationId)
      const number = conversation && (yield* store.whatsappNumber(conversation.numberId))
      const now = Date.now()
      const day = number ? localDate(now, yield* personZone(store, number.ownerId)) : ""
      const refused = refusalOf({ conversation, number, agentId, runs: number !== undefined && runs(number.ownerId), day, now })
      const link = number && linkOf(number.id)
      if (refused || !conversation || !number) return { refused: refused ?? "taken" }
      return link ? { conversation, number, link, day } : { refused: "offline" }
    })

  const leave = ({ conversationId, agentId, text, holds }: Outgoing): Effect.Effect<Sent> =>
    Effect.gen(function* () {
      const ok = yield* check(conversationId, agentId)
      if ("refused" in ok) return ok
      if (!(yield* holds)) return { refused: "changed" }
      const { conversation: c, number, link, day } = ok
      const count = countOn(number, day)
      const id = newId()
      const at = Date.now()
      yield* store.startWhatsappSend(
        number.id,
        { day, messagesToday: count.messagesToday + 1, contactsToday: count.contactsToday + (c.lastAt === null ? 1 : 0) },
        { conversationId, id, fromMe: true, agentId, kind: "text", text, at, state: "sending", told: true }
      )
      const state = yield* link.send(c.contact, id, text).pipe(
        Effect.as("sent" as const),
        // Only what surely stayed here counts as failed.
        Effect.catch((e) => Effect.succeed(e.code === "gone" || e.code === "unconfirmed" || e.code === "failed" ? ("unconfirmed" as const) : ("failed" as const)))
      )
      yield* store.settleWhatsapp(number.id, [id], state)
      if (state !== "failed") yield* store.updateWhatsappConversation(conversationId, { lastAt: Math.max(c.lastAt ?? 0, at) })
      return state
    })

  const send = (o: Outgoing): Effect.Effect<Sent> =>
    Effect.gen(function* () {
      const c = yield* store.whatsappConversation(o.conversationId)
      if (!c) return { refused: "taken" }
      const lane = laneOf(c.numberId)
      return yield* lane.turn.withPermits(1)(
        Effect.gen(function* () {
          yield* Effect.sleep(Math.max(0, lane.lastAt + (yield* Random.nextIntBetween(...PACE.gapMs)) - Date.now()))
          const ok = yield* check(o.conversationId, o.agentId)
          if ("refused" in ok) return ok
          const typing = (on: boolean) => Effect.ignore(ok.link.typing(ok.conversation.contact, on))
          yield* typing(true)
          return yield* Effect.sleep(PACE.typingMs(o.text)).pipe(
            // From here to the answer nothing cuts it: a message half sent would be one nobody knows about.
            Effect.andThen(Effect.uninterruptible(leave(o))),
            Effect.onExit((exit) => (exit._tag === "Success" && exit.value === "sent" ? Effect.void : typing(false))),
            Effect.ensuring(Effect.sync(() => { lane.lastAt = Date.now() }))
          )
        })
      )
    })

  /** Why a message couldn't go now, so nobody is asked about one that can't. */
  const refusal = (conversationId: string, agentId: string) => Effect.map(check(conversationId, agentId), (ok) => ("refused" in ok ? ok.refused : undefined))
  return { send, refusal }
}

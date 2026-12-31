// What arrives from WhatsApp → what is kept of it. A conversation no agent was given leaves a name and a time; its text ends here.
import { Effect } from "effect"
import type { Repository } from "#server/db"
import type { Incoming } from "./protocol"

/** Something happened in a conversation an agent has: the contact wrote, the person did from their phone, or the person gave it back to the agent. `person` also: they took it over in Zorel. */
export interface Arrival { readonly conversationId: string; readonly from: "contact" | "person" | "resumed" }

const TEXT_MAX = 10_000 // WhatsApp allows 65,536; past this it is no conversation

export const receive = (store: Repository, numberId: string, e: Incoming): Effect.Effect<Arrival | undefined> =>
  Effect.gen(function* () {
    if (e.method === "receipt") return yield* Effect.as(store.settleWhatsapp(numberId, e.params.ids, e.params.state), undefined)
    if (e.method === "contact") {
      const { lastAt: at, ...who } = e.params
      if (at !== undefined) yield* store.seenOnWhatsapp(numberId, { ...who, at })
      else if (who.name) yield* store.nameOnWhatsapp(numberId, who)
      return undefined
    }
    const { id, fromMe, at, kind, text } = e.params
    const number = yield* store.whatsappNumber(numberId)
    if (!number) return undefined
    const c = yield* store.seenOnWhatsapp(numberId, e.params)
    if (!c.agentId) return undefined
    const added = yield* store.addWhatsappMessage({ conversationId: c.id, id, fromMe, agentId: null, personId: null, kind, text: text.slice(0, TEXT_MAX), at, state: fromMe ? "sent" : "received", told: false })
    if (!added) return undefined
    if (!fromMe) return { conversationId: c.id, from: "contact" }
    // Counted from when they wrote: a message that waited while Zorel was off doesn't start a pause now.
    yield* store.updateWhatsappConversation(c.id, { pausedUntil: Math.max(c.pausedUntil ?? 0, at + number.pauseMinutes * 60_000) })
    return { conversationId: c.id, from: "person" }
  })

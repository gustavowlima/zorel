// WhatsApp over HTTP (spec 065), for owners and admins (capabilities.ts). Each sees and changes only the numbers they linked:
// another's is "not found".
import { Api, isTeammate, type WhatsAppConversation, type WhatsAppMessage, type WhatsAppNumber, WhatsAppUnavailable } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Actor } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { Store } from "#server/db"
import { localDate } from "#server/routines/routine-runs"
import { personZone } from "#server/routines/time-profile"
import { Runtime } from "#server/runtime"
import type { WhatsAppConversationRow, WhatsAppMessageRow, WhatsAppNumberRow } from "../repo/whatsapp"
import { give, isAlone, takeBack } from "./given"
import { WhatsApp } from "./numbers"
import { countOn } from "./rules"
import { phoneOf } from "./words"

const SHOWN = 300 // shortcut: a conversation shows its latest messages; add paging when one passes this

export const WhatsAppRoutes = HttpApiBuilder.group(Api, "whatsapp", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const audit = yield* Audit
    const whatsapp = yield* WhatsApp

    const messageView = ({ conversationId, id, fromMe, agentId, personId, kind, text, audio, at, state }: WhatsAppMessageRow): WhatsAppMessage => ({
      id, from: !fromMe ? "contact" : agentId ? "agent" : personId ? "zorel" : "phone", agentId, approved: agentId !== null && personId !== null, kind, text, at, state, audio: audio && { seconds: audio.seconds, wave: audio.wave }, hearing: whatsapp.voiceOf(conversationId, id)
    })
    const numberView = (row: WhatsAppNumberRow) =>
      Effect.map(personZone(store, row.ownerId), (zone): WhatsAppNumber => {
        const { messagesToday, contactsToday } = countOn(row, localDate(Date.now(), zone))
        const { id, name, phone, dailyMessages, dailyContacts, pauseMinutes, createdAt } = row
        return { id, name, phone, ...whatsapp.now(id), dailyMessages, dailyContacts, pauseMinutes, messagesToday, contactsToday, createdAt }
      })
    const view = (c: WhatsAppConversationRow) =>
      Effect.gen(function* () {
        const agent = c.agentId ? yield* store.agent(c.agentId) : undefined
        const [last] = agent ? yield* store.whatsappMessages(c.id, 1) : []
        const own: WhatsAppConversation = {
          id: c.id, name: c.name, phone: phoneOf(c.contact), lastAt: c.lastAt, agentId: c.agentId, chatId: c.chatId, alone: isAlone(agent, c.id), pausedUntil: c.pausedUntil,
          last: last ? messageView(last) : null, unread: last ? yield* store.unreadWhatsapp(c) : 0
        }
        return own
      })

    const myNumber = (id: string) =>
      Effect.gen(function* () {
        const row = yield* store.whatsappNumber(id)
        return row && row.ownerId === (yield* Actor).id ? row : yield* new HttpApiError.NotFound()
      })
    const myConversation = (id: string) =>
      Effect.gen(function* () {
        const conversation = yield* store.whatsappConversation(id)
        return conversation ? { conversation, number: yield* myNumber(conversation.numberId) } : yield* new HttpApiError.NotFound()
      })
    /** One an agent has: only those have messages here. */
    const myGiven = (id: string) => Effect.flatMap(myConversation(id), (mine) => (mine.conversation.agentId ? Effect.succeed(mine) : Effect.fail(new HttpApiError.NotFound())))
    const myVoice = (id: string, messageId: string) =>
      Effect.gen(function* () {
        const { conversation, number } = yield* myGiven(id)
        const message = yield* store.whatsappMessage(conversation.id, messageId)
        if (!message?.audio) return yield* new HttpApiError.NotFound()
        return { message, numberId: number.id, conversationId: conversation.id, id: message.id, ref: message.audio.ref }
      })
    const by = (id: string) => ({ actor: { type: "user" as const, id } })
    const unavailable = Effect.mapError(() => new WhatsAppUnavailable())

    return h
      .handle("numbers", () =>
        Effect.gen(function* () {
          const rows = yield* store.whatsappNumbers((yield* Actor).id)
          return { available: whatsapp.available(), numbers: yield* Effect.forEach(rows, numberView), chats: yield* store.whatsappChats(rows.map((n) => n.id)) }
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          if (!whatsapp.available()) return yield* new WhatsAppUnavailable()
          const row = yield* store.addWhatsappNumber({ id: crypto.randomUUID(), ownerId: (yield* Actor).id, name: payload.name, createdAt: Date.now() })
          yield* unavailable(whatsapp.link(row.id))
          return yield* numberView(row)
        })
      )
      .handle("link", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* myNumber(params.id)
          if (whatsapp.now(row.id).state === "stopped") yield* unavailable(whatsapp.link(row.id))
          return yield* numberView(row)
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const row = yield* myNumber(params.id)
          if (Object.keys(payload).length) yield* store.updateWhatsappNumber(row.id, payload)
          return yield* numberView({ ...row, ...payload })
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* myNumber(params.id)
          const given = (yield* store.whatsappConversations(row.id)).filter((c) => c.agentId)
          yield* Effect.forEach(given, (c) => takeBack(store, runtime, c), { discard: true })
          const told = yield* whatsapp.remove(row.id)
          yield* audit.record(Actions.whatsappUnlinked, { target: row, ...by(row.ownerId) })
          return { told }
        })
      )
      .handle("conversations", ({ params }) => Effect.flatMap(myNumber(params.id), (n) => Effect.flatMap(store.whatsappConversations(n.id), (rows) => Effect.forEach(rows, view))))
      .handle("contacts", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* myNumber(params.id)
          const people = yield* unavailable(whatsapp.contacts(row.id))
          return people.map((p) => ({ contact: p.chat, name: p.name, phone: phoneOf(p.chat) })).sort((a, b) => a.name.localeCompare(b.name))
        })
      )
      .handle("start", ({ params, payload }) =>
        Effect.gen(function* () {
          const row = yield* myNumber(params.id)
          // Only from the address book: a number typed in could be anyone's.
          const who = (yield* unavailable(whatsapp.contacts(row.id))).find((p) => p.chat === payload.contact)
          return who ? yield* view(yield* store.seenOnWhatsapp(row.id, who)) : yield* new HttpApiError.NotFound()
        })
      )
      .handle("give", ({ params, payload }) =>
        Effect.gen(function* () {
          const { conversation, number } = yield* myConversation(params.id)
          if (payload.agentId === null) {
            if (conversation.agentId) yield* audit.record(Actions.whatsappTaken, { target: number, ...by(number.ownerId), before: { agentId: conversation.agentId } })
            return yield* view(yield* Effect.tap(takeBack(store, runtime, conversation), () => whatsapp.moved(number.id)))
          }
          const agent = yield* store.agent(payload.agentId)
          if (!agent || agent.archivedAt || !isTeammate(agent)) return yield* new HttpApiError.NotFound()
          const given = yield* give(store, runtime, conversation, agent, payload.alone, number.ownerId)
          yield* audit.record(Actions.whatsappGiven, { target: number, ...by(number.ownerId), after: { agentId: agent.id, alone: payload.alone } })
          yield* whatsapp.moved(number.id)
          return yield* view(given)
        })
      )
      .handle("messages", ({ params }) => Effect.flatMap(myGiven(params.id), ({ conversation }) => Effect.map(store.whatsappMessages(conversation.id, SHOWN), (all) => all.map(messageView))))
      .handle("write", ({ params, payload }) =>
        Effect.gen(function* () {
          const { conversation, number } = yield* myGiven(params.id)
          if (whatsapp.now(number.id).state !== "connected") return yield* new WhatsAppUnavailable()
          const paused = (yield* whatsapp.pause(conversation, number))! // before it leaves, so the agent doesn't speak over it
          const sent = yield* whatsapp.write(paused, number.ownerId, payload.text)
          return sent ? messageView(sent) : yield* new WhatsAppUnavailable()
        })
      )
      .handle("hear", ({ params }) =>
        Effect.gen(function* () {
          const { message, ...voice } = yield* myVoice(params.id, params.messageId)
          if (message.text) return yield* new HttpApiError.NotFound()
          if (!(yield* unavailable(whatsapp.hear(voice)))) return yield* new WhatsAppUnavailable()
        })
      )
      .handle("listen", ({ params }) => Effect.flatMap(myVoice(params.id, params.messageId), ({ numberId, ref }) => unavailable(whatsapp.listen(numberId, ref))))
      .handle("seen", ({ params }) =>
        Effect.gen(function* () {
          const { conversation } = yield* myGiven(params.id)
          yield* store.updateWhatsappConversation(conversation.id, { seenAt: Date.now() })
          yield* whatsapp.moved(conversation.numberId)
        })
      )
      .handle("pause", ({ params }) => Effect.flatMap(myGiven(params.id), ({ conversation, number }) => Effect.flatMap(whatsapp.pause(conversation, number), (c) => view(c!))))
      .handle("resume", ({ params }) =>
        Effect.gen(function* () {
          const { conversation } = yield* myConversation(params.id)
          return yield* view((yield* whatsapp.resume(conversation.id))!)
        })
      )
  })
)

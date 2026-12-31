// Giving a conversation to an agent, and taking it back. The agent works on it in a Zorel chat made for that alone.
import type { Agent } from "@zorel/contracts"
import { Effect } from "effect"
import { permissionsOf, withAlways } from "#server/access/permissions"
import type { Repository } from "#server/db"
import type { WhatsAppConversationRow } from "../repo/whatsapp"
import type { RuntimeService } from "#server/runtime"
import { aloneKey } from "./rules"
import { labelOf } from "./words"

type Stops = Pick<RuntimeService, "interrupt" | "dropWaits">
/** The agent stops what it is doing in the conversation's chat, waiting cards included. */
export const stopWork = (store: Repository, runtime: Stops, chatId: string | null) =>
  chatId ? Effect.flatMap(store.activeTurns(chatId), (turns) => Effect.forEach(turns, (t) => runtime.interrupt(chatId, t.id), { discard: true })) : Effect.void
/** And nothing it left running calls it there again: the chat no longer is the conversation's. */
const closeChat = (store: Repository, runtime: Stops, chatId: string | null) => (chatId ? Effect.andThen(runtime.dropWaits(chatId), stopWork(store, runtime, chatId)) : Effect.void)

/** A new chat for the conversation, private to the number's owner. */
export const openChat = (store: Repository, c: WhatsAppConversationRow, agent: Agent, ownerId: string) =>
  Effect.gen(function* () {
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: agent.model, accountId: agent.accountId, effort: agent.effort, title: `WhatsApp: ${labelOf(c)}`, ownerId })
    return (yield* store.updateWhatsappConversation(c.id, { chatId: chat.id, readElsewhere: false }))!
  })

const setAlone = (store: Repository, agentId: string, conversationId: string, alone: boolean) =>
  Effect.gen(function* () {
    const agent = yield* store.agent(agentId)
    if (!agent) return
    const key = aloneKey(conversationId)
    const permissions = permissionsOf(agent)
    if (permissions.always.includes(key) === alone) return
    yield* store.updateAgent(agentId, { permissions: alone ? withAlways(permissions, key) : { ...permissions, always: permissions.always.filter((k) => k !== key) } })
  })

export const isAlone = (agent: Agent | undefined, conversationId: string) => agent !== undefined && permissionsOf(agent).always.includes(aloneKey(conversationId))

export const takeBack = (store: Repository, runtime: Stops, c: WhatsAppConversationRow) =>
  Effect.gen(function* () {
    if (c.agentId) yield* setAlone(store, c.agentId, c.id, false)
    const free = yield* store.updateWhatsappConversation(c.id, { agentId: null, chatId: null, pausedUntil: null }) // its messages go with it (a trigger)
    yield* closeChat(store, runtime, c.chatId)
    return free!
  })

// Another agent, or this one starting to answer alone, starts in a new chat: what was read in the old one stays there.
export const give = (store: Repository, runtime: Stops, c: WhatsAppConversationRow, agent: Agent, alone: boolean, ownerId: string) =>
  Effect.gen(function* () {
    const same = c.agentId === agent.id
    const fresh = !same || !c.chatId || (alone && !isAlone(agent, c.id))
    if (c.agentId && !same) yield* setAlone(store, c.agentId, c.id, false)
    if (fresh) {
      yield* store.updateWhatsappConversation(c.id, { agentId: agent.id, chatId: null, ...(!same && { pausedUntil: null }) })
      yield* closeChat(store, runtime, c.chatId)
    }
    yield* setAlone(store, agent.id, c.id, alone)
    return fresh ? yield* openChat(store, c, agent, ownerId) : (yield* store.whatsappConversation(c.id))!
  })

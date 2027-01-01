// Telegram channel (spec 007): talk to Zorel from Telegram through the person's own bot. Long polling, so it works
// from a computer with no public address. Only paired Telegram accounts get through: pairing is a one-time code shown
// in Settings and sent to the bot as "/pair CODE" (10 minutes). Each Telegram chat is a Zorel chat; a message goes in
// through the runtime like one typed in the app and the reply comes back. The token lives in the keychain. An account
// belongs to the person who made its code: it hears, opens and decides only what they could in the app.
import type { Approval, ChatEvent } from "@zorel/contracts/events"
import { Actor, LOCAL_ACTOR, People } from "#server/access/access"
import { accountOwner, decidable, type Viewer } from "#server/access/visibility"
import { Data, type Duration, Effect, Layer, Schedule, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { type Repository, Store } from "#server/db"
import { isTeammate } from "@zorel/contracts"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { json, noteActivity } from "#server/routines/time-profile"

export const TELEGRAM_KEY = "TELEGRAM_BOT_TOKEN"
const USERS = "telegramUsers" // JSON: paired Telegram accounts, each with its person
const CHATS = "telegramChats" // JSON: Telegram chat id → Zorel chat id
export const TELEGRAM_AGENT = "telegramAgent" // the agent that answers Telegram (Settings › Connectors); unset: the one used last
const OFFSET = "telegramOffset" // the next update to read
const PAIR_MS = 10 * 60_000
const POLL_S = 25 // Telegram holds the request open this long when there's nothing new
const MAX_TEXT = 4_000 // under Telegram's 4,096 per message
const api = () => process.env.ZOREL_TELEGRAM_API ?? "https://api.telegram.org" // tests point it at a fake

let pairing: { code: string; until: number; personId: string } | undefined
// A new one-time code (the previous one stops working).
export function newPairingCode(personId: string): { code: string; until: number } {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("")
  pairing = { code, until: Date.now() + PAIR_MS, personId }
  return pairing
}
export const pairingCode = () => (pairing && pairing.until > Date.now() ? pairing : undefined)

/** What Telegram didn't do, in its own words when it has any. Never the address: it holds the bot's token. */
export class TelegramFailed extends Data.TaggedError("TelegramFailed")<{ readonly message: string }> {}

export const call = <T>(token: string, method: string, body: Record<string, unknown>, limit: Duration.Input = "15 seconds"): Effect.Effect<T, TelegramFailed> =>
  HttpClientRequest.post(`${api()}/bot${token}/${method}`).pipe(
    HttpClientRequest.bodyJsonUnsafe(body),
    HttpClient.execute,
    Effect.flatMap((res) => Effect.map(res.json, (answer) => ({ ...(answer as { ok: boolean; result?: T; description?: string }), status: res.status }))),
    Effect.timeout(limit),
    Effect.mapError((e) => `no answer (${e._tag === "HttpClientError" ? e.reason._tag : e._tag})`),
    Effect.flatMap((a) => (a.ok ? Effect.succeed(a.result as T) : Effect.fail(a.description ?? String(a.status)))),
    Effect.mapError((why) => new TelegramFailed({ message: `Telegram ${method}: ${why}` })),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true), // a span would carry the address
    Effect.provide(FetchHttpClient.layer)
  )

// For what may fail without stopping the rest: whether Telegram took it.
const tell = (token: string, method: string, body: Record<string, unknown>): Effect.Effect<boolean> =>
  call(token, method, body).pipe(Effect.as(true), Effect.catch((e) => Effect.as(Effect.logWarning(e.message), false)))

// A text in as many messages as it takes; whether any went through.
const PART = new RegExp(`[\\s\\S]{1,${MAX_TEXT}}`, "g")
const say = (token: string, chat: number, text: string): Effect.Effect<boolean> =>
  Effect.map(Effect.forEach(text.match(PART) ?? [""], (part) => tell(token, "sendMessage", { chat_id: chat, text: part })), (sent) => sent.some(Boolean))

interface Update {
  update_id: number
  message?: { text?: string; chat: { id: number }; from?: { id: number; first_name?: string } }
  // A tap on a card's button (spec 013: an "Ask me" or a routine's write, answered from Telegram).
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number }; message_id: number } }
}

interface Paired extends Viewer {
  readonly account: number // the Telegram user id, which is also their private chat with the bot
}
// The paired accounts whose person is here. One kept as a bare number was paired before accounts had a person: this
// computer's one person locally; on a team server nobody's, so it pairs again.
export const telegramUsers = Effect.gen(function* () {
  const people = yield* People
  const kept = json<Array<number | { id: number; personId: string }>>(yield* (yield* Store).preference(USERS), [])
  return kept.flatMap((u): Paired[] => {
    const { id: account, personId } = typeof u === "number" ? { id: u, personId: LOCAL_ACTOR.id } : u
    const role = people.role?.(personId)
    return role ? [{ account, id: personId, role }] : []
  })
})
// Sends each paired person the text that is theirs (spec 012: a routine's result, the morning brief); undefined: nothing
// for them. When nobody got it `sent` is false, so the caller falls back to the app's notification.
export const sayToPaired = <E, R>(textFor: (person: Viewer) => Effect.Effect<string | undefined, E, R>) =>
  Effect.gen(function* () {
    const token = (yield* Secrets).get(TELEGRAM_KEY)
    if (!token) return { sent: false }
    const sent = yield* Effect.forEach(yield* telegramUsers, (u) => Effect.flatMap(textFor(u), (text) => (text ? say(token, u.account, text) : Effect.succeed(false))))
    return { sent: sent.some(Boolean) }
  })
// A routine's card on Telegram (spec 013, FR-019): what it asks, with two buttons. The answer comes back as a
// callback ("ap:<approval id>:y|n"), taken only from an account whose person may decide it, as in the app.
const CARD = "ap:"
export const askOnTelegram = (a: Approval) =>
  Effect.gen(function* () {
    const token = (yield* Secrets).get(TELEGRAM_KEY)
    if (!token) return
    const users = yield* Effect.filter(yield* telegramUsers, (u) => Effect.map(decidable(u, a.id), (card) => !!card))
    const question = a.kind === "question"
    const text = [a.summary, a.args?.slice(0, 1500)].filter(Boolean).join("\n\n")
    const keyboard = { inline_keyboard: [[{ text: question ? "Yes" : "Allow", callback_data: `${CARD}${a.id}:y` }, { text: question ? "No" : "Deny", callback_data: `${CARD}${a.id}:n` }]] }
    yield* Effect.forEach(users, (u) => tell(token, "sendMessage", { chat_id: u.account, text: text.slice(0, MAX_TEXT), reply_markup: keyboard }), { discard: true })
  })
export const parseCard = (data: string | undefined): { id: string; approve: boolean } | undefined => {
  const m = data ? /^ap:([0-9a-f-]{36}):([yn])$/.exec(data) : null
  return m ? { id: m[1]!, approve: m[2] === "y" } : undefined
}

export const unpairTelegram = Effect.gen(function* () {
  const store = yield* Store
  yield* store.setPreference(USERS, "[]")
})

// What each chat event means on the Telegram side while a message waits for its reply: a note to send now, or the
// reply that ends the wait. Turn events count only for this message's turn; events not listed mean nothing here.
type Outcome = { readonly notify?: string; readonly reply?: string } | undefined
type On<K extends ChatEvent["_tag"]> = (e: Extract<ChatEvent, { _tag: K }>, turnId: string | undefined) => Outcome
const ON_EVENT: { readonly [K in ChatEvent["_tag"]]?: On<K> } = {
  approval: (e) => ({ notify: `Waiting for your approval in Zorel: ${e.approval.summary}` }),
  // A quiet routine turn saves no reply (null): nothing to report, as the app words it.
  "turn-completed": (e, turnId) => (e.turn.id === turnId ? { reply: e.message?.text ?? "Nothing to report." } : undefined),
  "turn-failed": (e, turnId) => (e.turn.id === turnId ? { reply: `The reply failed: ${e.turn.error ?? "unknown error"}` } : undefined),
  interrupted: (e, turnId) => (e.turn.id === turnId ? { reply: e.message?.text ?? "Stopped." } : undefined)
}
const onEvent = (e: ChatEvent, turnId: string | undefined): Outcome => (ON_EVENT[e._tag] as On<ChatEvent["_tag"]> | undefined)?.(e as never, turnId)

export const TelegramChannel = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const secrets = yield* Secrets
    const scope = yield* Effect.scope

    // The bot's commands for a paired account: what each does, and the answer it sends.
    const COMMANDS: Record<string, (chat: number) => Effect.Effect<string>> = {
      "/start": () => Effect.succeed("Hi! Send a message to talk to Zorel; /new starts a new chat."),
      "/new": (chat) =>
        Effect.gen(function* () {
          const map = json<Record<string, string>>(yield* store.preference(CHATS), {})
          delete map[chat]
          yield* store.setPreference(CHATS, JSON.stringify(map))
          return "New chat. What's next?"
        })
    }

    // A paired person's message: into its Zorel chat, and the reply (or what stopped it) back.
    const relay = (token: string, u: Update, chatTg: number, person: Viewer, text: string) =>
      Effect.gen(function* () {
        const map = json<Record<string, string>>(yield* store.preference(CHATS), {})
        let chatId = map[chatTg]
        if (!chatId || !(yield* store.chat(chatId)) || (yield* accountOwner(store, chatId)) !== person.id) {
          // Answered by an agent, never anonymously (spec 015): the one chosen for Telegram, else the one used last.
          const agent = yield* channelAgent(store, yield* store.preference(TELEGRAM_AGENT))
          if (!agent) return yield* say(token, chatTg, "Create an agent in Zorel first: it answers here.")
          chatId = (yield* store.createChat({ projectId: null, agentIds: [agent.id], model: agent.model, accountId: agent.accountId, title: "Telegram", ownerId: person.id })).id
          yield* store.setPreference(CHATS, JSON.stringify({ ...map, [chatTg]: chatId }))
        }
        yield* tell(token, "sendChatAction", { chat_id: chatTg, action: "typing" })
        // Subscribed first, then sent (on the snapshot), so no event of this turn is missed.
        let turnId: string | undefined
        const reply = yield* runtime.subscribeChat(chatId).pipe(
          Stream.mapEffect((e) =>
            Effect.gen(function* () {
              if (e._tag === "snapshot") {
                turnId = (yield* runtime.send({ chatId: chatId!, clientId: `tg-${u.update_id}`, text })).turnId
                return undefined
              }
              const outcome = onEvent(e, turnId)
              if (outcome?.notify) yield* say(token, chatTg, outcome.notify)
              return outcome?.reply
            })
          ),
          Stream.filter((r): r is string => r !== undefined),
          Stream.runHead
        )
        yield* say(token, chatTg, (reply._tag === "Some" ? reply.value : "No reply.").trim() || "(empty reply)")
      }).pipe(Effect.catchCause((c) => Effect.logWarning("telegram relay failed", String(c))))

    // A tap on a card: decided as the account's person, when they may; the buttons go away either way.
    const answer = (token: string, q: NonNullable<Update["callback_query"]>) =>
      Effect.gen(function* () {
        const card = parseCard(q.data)
        const person = (yield* telegramUsers).find((u) => u.account === q.from.id)
        const over = "Already answered or expired."
        // On a team server Telegram never gives full access, whoever taps: that is for the app.
        const decide = (id: string, approve: boolean, who: Viewer) =>
          runtime.decide(id, approve ? "approved" : "denied").pipe(
            Effect.as(approve ? "Done: yes." : "Done: no."),
            Effect.catchTags({ ApprovalNotFound: () => Effect.succeed(over), AdminsOnly: () => Effect.succeed("Only an admin can give full access, in Zorel.") }),
            Effect.provideService(Actor, { id: who.id, role: process.env.ZOREL_SERVER === "1" ? "member" : who.role })
          )
        const said = !card || !person ? "This isn't yours to answer." : (yield* decidable(person, card.id)) ? yield* decide(card.id, card.approve, person) : over
        yield* tell(token, "answerCallbackQuery", { callback_query_id: q.id, text: said })
        if (q.message && card && person) yield* tell(token, "editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } })
      })

    const handle = (token: string, u: Update) =>
      Effect.gen(function* () {
        if (u.callback_query) return yield* answer(token, u.callback_query)
        const m = u.message
        const text = m?.text?.trim()
        if (!m || !text || !m.from) return
        const users = yield* telegramUsers
        const from = m.from.id
        const person = users.find((x) => x.account === from)
        if (!person) {
          const code = pairingCode()
          const offered = text.match(/^\/pair\s+(\S+)/i)?.[1]?.toUpperCase()
          if (code && offered === code.code) {
            pairing = undefined // one use
            yield* store.setPreference(USERS, JSON.stringify([...users.map((x) => ({ id: x.account, personId: x.id })), { id: from, personId: code.personId }]))
            return yield* say(token, m.chat.id, "Paired with Zorel. Send a message to start; /new starts a new chat.")
          }
          return yield* say(token, m.chat.id, "This bot is private. To use it, open Zorel › Settings › Connectors and send /pair with the code shown there.")
        }
        const command = COMMANDS[text]
        if (command) return yield* say(token, m.chat.id, yield* command(m.chat.id))
        yield* noteActivity(store) // the person is here (spec 012: their day starts)
        yield* Effect.forkIn(relay(token, u, m.chat.id, person, text), scope) // a long reply doesn't hold the next messages
      })

    const poll = Effect.gen(function* () {
      const token = secrets.get(TELEGRAM_KEY)
      if (!token) return yield* Effect.sleep("3 seconds") // a keychain read in memory: cheap
      const offset = Number(yield* store.preference(OFFSET)) || 0
      const updates = yield* call<Update[]>(token, "getUpdates", { offset, timeout: POLL_S, allowed_updates: ["message", "callback_query"] }, (POLL_S + 10) * 1000)
      for (const u of updates) {
        yield* store.setPreference(OFFSET, String(u.update_id + 1)) // first: a message that breaks is never read twice
        yield* handle(token, u)
      }
    }).pipe(Effect.catchCause((c) => Effect.logWarning("telegram poll failed", String(c)).pipe(Effect.andThen(Effect.sleep("10 seconds")))))

    yield* Effect.forkScoped(Effect.repeat(poll, Schedule.forever))
  })
)

// Who answers a channel: the chosen teammate (picking it puts it in Telegram, spec 041), else the agent of the most recent chat that
// has one, else the first teammate; none when the person has no agents.
export const channelAgent = (store: Repository, chosen: string | null | undefined) =>
  Effect.gen(function* () {
    const agents = (yield* store.agents()).filter(isTeammate)
    const pick = agents.find((a) => a.id === chosen)
    if (pick) return pick
    const recent = [...(yield* store.chats())].sort((a, b) => (b.lastAt ?? b.createdAt) - (a.lastAt ?? a.createdAt))
    for (const c of recent) for (const id of c.agentIds) {
      const a = agents.find((x) => x.id === id)
      if (a) return a
    }
    return agents[0]
  })

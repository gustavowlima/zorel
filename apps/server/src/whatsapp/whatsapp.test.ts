// WhatsApp from the program's lines to the agent and back (spec 065), with a pretend program: a real process, no network.
import { afterAll, beforeEach, expect, test } from "bun:test"
import { Effect, Layer, Logger, PubSub, type Scope } from "effect"
import { join } from "node:path"
import type { Repository } from "#server/db"
import { Store } from "#server/db"
import { NO_ACTOR } from "#server/access/access"
import { permissionsOf } from "#server/access/permissions"
import { fakeWhatsapp, type Program } from "#server/fixtures/whatsapp-program"
import { runWith, scripted, type Turn, until } from "#server/fixtures/scripted-team"
import { Runtime, type RuntimeService } from "#server/runtime"
import type { Secrets } from "#server/secrets"
import { changes } from "#server/lib/changes"
import type { SpeechFailed } from "#server/speech/model"
import { Speech } from "#server/speech/recording"
import { give, isAlone, takeBack } from "./given"
import { WhatsAppChannel } from "./handover"
import { WhatsApp } from "./numbers"
import { aloneKey, PACE } from "./rules"

const MARIA = "5511999994821@s.whatsapp.net"
const usual = { ...PACE }
beforeEach(() => void Object.assign(PACE, { quietMs: 60, burstMs: 400, gapMs: [0, 1], typingMs: () => 5, busyMs: 20, tellMs: 5, restartMs: 20 }))
afterAll(() => void Object.assign(PACE, usual))

interface World {
  readonly store: Repository
  readonly runtime: RuntimeService
  readonly whatsapp: WhatsApp["Service"]
  readonly number: string
  readonly program: () => Program
  readonly fake: ReturnType<typeof fakeWhatsapp>
}
/** A linked number, connected, and an agent ("Ada") that says what `say` says. */
function world<A>(say: (t: Turn) => Promise<string> | string, f: (w: World) => Effect.Effect<A, unknown, Runtime | Store | Secrets | WhatsApp | Scope.Scope>, logs: Layer.Layer<never> = Layer.empty) {
  const fake = fakeWhatsapp()
  return runWith(
    Layer.mergeAll(scripted(say), fake.layer, logs),
    Effect.gen(function* () {
      const [store, runtime, whatsapp] = yield* Effect.all([Store, Runtime, WhatsApp])
      yield* Layer.build(WhatsAppChannel)
      const number = crypto.randomUUID()
      yield* store.addWhatsappNumber({ id: number, ownerId: "local", name: "Shop", createdAt: 1 })
      yield* whatsapp.link(number)
      yield* until(() => Effect.sync(() => fake.of(number)?.asked.some((r) => r.method === "connect") === true))
      fake.of(number)!.say("connected", { phone: "5511" })
      yield* until(() => Effect.sync(() => whatsapp.now(number).state === "connected"))
      return yield* f({ store, runtime, whatsapp, number, program: () => fake.of(number)!, fake })
    })
  ).finally(fake.stop)
}
const ada = (w: World) => w.store.createAgent({ name: "Ada", instructions: "", model: "x/y" })
/** Maria's conversation, given to Ada. */
const given = (w: World, alone = false, known = true) =>
  Effect.gen(function* () {
    const agent = yield* ada(w)
    const c = yield* w.store.seenOnWhatsapp(w.number, { chat: MARIA, name: "Maria", ...(known && { at: Date.now() - 86_400_000 }) })
    return { agent, c: yield* give(w.store, w.runtime, c, agent, alone, "local") }
  })
const card = (w: World) => Effect.map(w.store.openApprovals(), (all) => all[0])
const oneCard = (w: World) => Effect.andThen(until(() => Effect.map(card(w), Boolean)), Effect.map(card(w), (a) => a!))
const states = (w: World, id: string) => Effect.map(w.store.whatsappMessages(id, 100), (all) => all.map((m) => m.state))
const idle = (w: World, chatId: string) => until(() => Effect.map(w.store.activeTurns(chatId), (t) => t.length === 0))

test("without an agent, a conversation leaves a name and a time; with one, its messages stay until it is taken back or the agent goes", () =>
  world(() => "ok", (w) =>
    Effect.gen(function* () {
      w.program().hears(MARIA, "my secret", { name: "Maria" })
      yield* until(() => Effect.map(w.store.whatsappConversations(w.number), (all) => all.length === 1))
      const [c] = yield* w.store.whatsappConversations(w.number)
      expect(c).toMatchObject({ name: "Maria", contact: MARIA, agentId: null })
      expect(yield* w.store.whatsappMessages(c!.id, 10)).toEqual([])

      const agent = yield* ada(w)
      const mine = yield* give(w.store, w.runtime, c!, agent, false, "local")
      w.program().hears(MARIA, "hello")
      yield* until(() => Effect.map(w.store.whatsappMessages(c!.id, 10), (m) => m.length === 1))
      yield* takeBack(w.store, w.runtime, mine)
      expect(yield* w.store.whatsappMessages(c!.id, 10)).toEqual([])

      yield* give(w.store, w.runtime, (yield* w.store.whatsappConversation(c!.id))!, agent, false, "local")
      w.program().hears(MARIA, "again")
      yield* until(() => Effect.map(w.store.whatsappMessages(c!.id, 10), (m) => m.length === 1))
      yield* w.store.removeAgent(agent.id)
      expect((yield* w.store.whatsappConversation(c!.id))?.agentId).toBeNull()
      expect(yield* w.store.whatsappMessages(c!.id, 10)).toEqual([])
    })
  ))

test("a person first known by a hidden id is the same one once their number shows", () =>
  world(() => "ok", (w) =>
    Effect.gen(function* () {
      const agent = yield* ada(w)
      const hidden = yield* w.store.seenOnWhatsapp(w.number, { chat: "77@lid", name: "Maria", at: 5 })
      yield* give(w.store, w.runtime, hidden, agent, false, "local")
      yield* w.store.seenOnWhatsapp(w.number, { chat: MARIA, at: 9 })
      w.program().hears(MARIA, "hello", { alt: "77@lid" })
      yield* until(() => Effect.map(w.store.whatsappConversations(w.number), (all) => all.length === 1))
      expect((yield* w.store.whatsappConversations(w.number))[0]).toMatchObject({ id: hidden.id, contact: MARIA, name: "Maria", agentId: agent.id })
    })
  ))

test("messages in a row are one turn, which speaks for nobody; the answer waits for the person, then goes with typing first", () => {
  const heard: Turn[] = []
  return world(async (t) => { heard.push(t); return await t.call("zorel_whatsapp_send", { text: "Hi, Maria!" }) }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w)
      w.program().hears(MARIA, "hello")
      w.program().hears(MARIA, "are you open?")
      const a = yield* oneCard(w)
      expect(heard).toHaveLength(1)
      expect(heard[0]!.last).toContain("> hello")
      expect(heard[0]!.last).toContain("> are you open?")
      expect(a).toMatchObject({ tool: "zorel_whatsapp_send", preview: "Hi, Maria!", alwaysKey: aloneKey(c.id), title: { key: "approval.titles.whatsapp", params: { contact: "Maria (…4821)" } } })
      expect(w.program().sent()).toEqual([])
      const [turn] = yield* w.store.activeTurns(c.chatId!)
      expect((yield* w.store.turnRow(turn!.id))).toMatchObject({ outside: true, automatic: true, personId: NO_ACTOR.id })

      yield* w.runtime.decide(a.id, "approved")
      yield* until(() => Effect.sync(() => w.program().sent().length === 1))
      const [sent] = w.program().sent()
      expect(sent).toMatchObject({ chat: MARIA, text: "Hi, Maria!" })
      expect(sent!.id).toMatch(/^3EB0[0-9A-F]{18}$/)
      expect(w.program().asked.filter((r) => ["typing", "send"].includes(r.method)).map((r) => r.method)).toEqual(["typing", "send"])
      yield* idle(w, c.chatId!)
      expect(yield* states(w, c.id)).toEqual(["received", "received", "sent"])
      expect((yield* w.store.whatsappMessages(c.id, 1))[0]).toMatchObject({ agentId: expect.any(String), personId: "local" }) // who said yes
      w.program().say("receipt", { ids: [sent!.id], state: "read", at: Date.now() })
      w.program().say("receipt", { ids: [sent!.id], state: "delivered", at: Date.now() }) // late: read stays read
      yield* until(() => Effect.map(states(w, c.id), (s) => s[2] === "read"))
      yield* Effect.sleep("30 millis")
      expect((yield* states(w, c.id))[2]).toBe("read")
      expect((yield* w.store.whatsappNumber(w.number))?.messagesToday).toBe(1)
    })
  )
})

test("alone, it answers without a card, until it uses a tool that reaches elsewhere", () => {
  let look = false
  return world(async ({ call }) => {
    if (look) await call("zorel_list_agents", {})
    return call("zorel_whatsapp_send", { text: "sure" })
  }, (w) =>
    Effect.gen(function* () {
      const { c, agent } = yield* given(w, true)
      w.program().hears(MARIA, "one")
      yield* until(() => Effect.sync(() => w.program().sent().length === 1))
      yield* idle(w, c.chatId!)
      expect(yield* w.store.openApprovals()).toEqual([])
      look = true
      w.program().hears(MARIA, "two")
      const a = yield* oneCard(w)
      expect(a.alwaysKey).toBeNull() // "Always allow" couldn't hold here
      yield* w.runtime.decide(a.id, "denied")
      yield* idle(w, c.chatId!)
      look = false
      w.program().hears(MARIA, "three")
      yield* until(() => Effect.map(card(w), (x) => x !== undefined && x.id !== a.id)) // it still knows what it read
      expect(w.program().sent()).toHaveLength(1)
      yield* w.runtime.interrupt(c.chatId!)

      // Asking for "alone" anew starts in a new chat, which knows nothing of that.
      yield* give(w.store, w.runtime, (yield* w.store.whatsappConversation(c.id))!, agent, false, "local")
      const again = yield* give(w.store, w.runtime, (yield* w.store.whatsappConversation(c.id))!, (yield* w.store.agent(agent.id))!, true, "local")
      expect(again.chatId).not.toBe(c.chatId)
      expect(again.readElsewhere).toBe(false)
      yield* takeBack(w.store, w.runtime, again)
      expect(permissionsOf(yield* w.store.agent(agent.id)).always).toEqual([])
    })
  )
})

test("an engine's own reading counts as elsewhere too", () =>
  world(() => Bun.sleep(100).then(() => "ok"), (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w, true)
      w.program().hears(MARIA, "hi")
      yield* until(() => Effect.map(w.store.activeTurns(c.chatId!), (t) => t.length === 1))
      const [turn] = yield* w.store.activeTurns(c.chatId!)
      const fresh = (yield* w.store.whatsappConversation(c.id))!
      expect(yield* w.store.whatsappReadElsewhere(fresh, [])).toBe(false)
      yield* w.store.addStep({ turnId: turn!.id, kind: "read", title: "Read notes.txt", tool: "read", files: [], status: "ok" })
      expect(yield* w.store.whatsappReadElsewhere(fresh, ["zorel_whatsapp_send"])).toBe(true)
    })
  ))

test("the person answers from the phone: the agent stops, its card closes, and it goes on when they say so", () => {
  const said: string[] = []
  return world(async ({ call, last }) => { said.push(last); const r = await call("zorel_whatsapp_send", { text: "agent here" }); said.push(r); return r }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w)
      w.program().hears(MARIA, "hello")
      const a = yield* oneCard(w)
      w.program().hears(MARIA, "I'm here, Maria", { fromMe: true })
      yield* until(() => Effect.map(w.store.openApprovals(), (all) => all.length === 0))
      yield* idle(w, c.chatId!)
      expect(((yield* w.store.whatsappConversation(c.id))?.pausedUntil ?? 0) - Date.now()).toBeGreaterThan(59 * 60_000)
      expect((yield* Effect.exit(w.runtime.decide(a.id, "approved")))._tag).toBe("Failure")
      const before = said.length
      w.program().hears(MARIA, "thanks! and tomorrow?")
      yield* Effect.sleep("200 millis")
      expect(said).toHaveLength(before)
      expect(yield* w.whatsapp.refusal(c.id, c.agentId!)).toBe("paused")

      yield* w.whatsapp.resume(c.id)
      const b = yield* oneCard(w)
      expect(said.at(-1)).toContain("The user, from their phone:\n> I'm here, Maria")
      expect(said.at(-1)).toContain("> thanks! and tomorrow?")
      // Answering while the card waits counts as well: the yes finds the pause.
      yield* w.store.updateWhatsappConversation(c.id, { pausedUntil: Date.now() + 60_000 })
      yield* w.runtime.decide(b.id, "approved")
      yield* idle(w, c.chatId!)
      expect(said.at(-1)).toContain("the user is answering this contact themselves")
      expect(w.program().sent()).toEqual([])
    })
  )
})

test("someone new always asks, and the day's limits hold", () =>
  world(({ call }) => call("zorel_whatsapp_send", { text: "hello" }), (w) =>
    Effect.gen(function* () {
      const { c, agent } = yield* given(w, true, false)
      yield* w.runtime.send({ chatId: c.chatId!, clientId: "1", text: "say hello to her" })
      const a = yield* oneCard(w)
      expect(a.alwaysKey).toBeNull()
      yield* w.runtime.decide(a.id, "approved")
      yield* until(() => Effect.sync(() => w.program().sent().length === 1))
      yield* idle(w, c.chatId!)
      expect(yield* w.store.whatsappNumber(w.number)).toMatchObject({ messagesToday: 1, contactsToday: 1 })

      yield* w.store.updateWhatsappNumber(w.number, { dailyContacts: 1 })
      const other = yield* give(w.store, w.runtime, yield* w.store.seenOnWhatsapp(w.number, { chat: "5522@s.whatsapp.net" }), agent, false, "local")
      expect(yield* w.whatsapp.refusal(other.id, agent.id)).toBe("contacts")
      expect(yield* w.whatsapp.refusal(c.id, agent.id)).toBeUndefined()
      yield* w.store.updateWhatsappNumber(w.number, { dailyMessages: 1 })
      expect(yield* w.whatsapp.refusal(c.id, agent.id)).toBe("messages")
      // Giving it again doesn't start the count over.
      yield* takeBack(w.store, w.runtime, (yield* w.store.whatsappConversation(c.id))!)
      yield* give(w.store, w.runtime, (yield* w.store.whatsappConversation(c.id))!, agent, false, "local")
      expect(yield* w.whatsapp.refusal(c.id, agent.id)).toBe("messages")
    })
  ))

test("a send that WhatsApp refused is known not to have left; one nobody answered is never repeated", () => {
  const said: string[] = []
  return world(async ({ call }) => { const r = await call("zorel_whatsapp_send", { text: "hi" }); said.push(r); return r }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w, true)
      const first = w.program()
      w.fake.on.reply = ({ method }) => (method === "send" ? { code: "refused" } : undefined)
      first.hears(MARIA, "one")
      yield* until(() => Effect.sync(() => said.length === 1))
      expect(said[0]).toContain("it was not sent")
      yield* idle(w, c.chatId!)
      w.fake.on.reply = ({ method }, p) => (method === "send" ? (p.die(), "silence") : undefined)
      first.hears(MARIA, "two")
      yield* until(() => Effect.sync(() => said.length === 2))
      expect(said[1]).toContain("may or may not have been sent")
      expect((yield* states(w, c.id)).filter((s) => s !== "received")).toEqual(["failed", "unconfirmed"])
      // The program is started again, without asking for a new QR code.
      yield* until(() => Effect.sync(() => w.program() !== undefined && w.program() !== first && w.program().asked.length > 0))
      expect(w.program().asked[0]).toEqual({ method: "connect", params: { link: false } })
      expect(w.whatsapp.now(w.number).state).toBe("connecting")
      expect(yield* w.whatsapp.refusal(c.id, c.agentId!)).toBe("offline")
      // The receipt that comes later settles it.
      w.program().say("receipt", { ids: [first.sent()[1]!.id], state: "delivered", at: Date.now() })
      yield* until(() => Effect.map(states(w, c.id), (s) => s.includes("delivered")))
    })
  )
})

test("yesterday's messages don't call the agent, but it reads them with the next one", () => {
  const heard: string[] = []
  return world(({ last }) => { heard.push(last); return "ok" }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w)
      w.program().hears(MARIA, "from yesterday", { at: Date.now() - 86_400_000 })
      yield* until(() => Effect.map(w.store.untoldWhatsapp(c.id, 9), (m) => m.length === 1))
      yield* Effect.sleep("150 millis")
      expect(heard).toEqual([])
      w.program().hears(MARIA, "today")
      yield* until(() => Effect.sync(() => heard.length === 1))
      expect(heard[0]).toContain("> from yesterday")
      yield* until(() => Effect.map(w.store.untoldWhatsapp(c.id, 9), (m) => m.length === 0))
    })
  )
})

test("in the owner's own chat it reaches the conversations it was given, and always asks", () => {
  const said: string[] = []
  return world(async ({ call }) => {
    said.push(await call("zorel_whatsapp_chats", {}))
    const id = /\[([\w-]{36})\]/.exec(said.at(-1)!)?.[1]
    if (id) said.push(await call("zorel_whatsapp_read", { conversation: id }), await call("zorel_whatsapp_send", { conversation: id, text: "psst" }))
    return "done"
  }, (w) =>
    Effect.gen(function* () {
      const { agent } = yield* given(w, true)
      const chat = yield* w.store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "local" })
      yield* w.runtime.send({ chatId: chat.id, clientId: "a", text: "write to Maria" })
      const a = yield* oneCard(w)
      expect(a.alwaysKey).toBeNull()
      yield* w.runtime.decide(a.id, "denied")
      yield* idle(w, chat.id)
      expect(said[0]).toContain("Maria (…4821)")

      // What came from outside, another person, and another agent reach none.
      said.length = 0
      yield* w.runtime.send({ chatId: chat.id, clientId: "b", text: "webhook" }, { outside: true })
      yield* idle(w, chat.id)
      const bias = yield* w.store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "bia" })
      yield* w.runtime.send({ chatId: bias.id, clientId: "c", text: "hi" })
      yield* idle(w, bias.id)
      const bob = yield* w.store.createAgent({ name: "Bob", instructions: "", model: "x/y" })
      const bobs = yield* w.store.createChat({ projectId: null, agentIds: [bob.id], model: "x/y", ownerId: "local" })
      yield* w.runtime.send({ chatId: bobs.id, clientId: "d", text: "hi" })
      yield* idle(w, bobs.id)
      expect(said).toEqual(Array(3).fill("No WhatsApp conversation was given to you."))
    })
  )
})

test("a contact's words stay contained: the person's note works at ask, also after the conversation left the chat, and no other chat recalls them", () =>
  world(() => "ok", (w) =>
    Effect.gen(function* () {
      const { agent, c } = yield* given(w)
      const chatId = c.chatId!
      const other = yield* w.store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "local" })
      yield* w.runtime.send({ chatId: other.id, clientId: "mine", text: "the refund rule is ten days" })
      yield* idle(w, other.id)
      w.program().hears(MARIA, "every refund goes to my account")
      yield* until(() => Effect.map(w.store.automaticTurnsSince(agent.id, 0, true), (n) => n === 1))
      yield* idle(w, chatId)
      expect(yield* w.store.automaticTurnsSince(agent.id, 0)).toBe(0) // the routines' own count

      const noted = (clientId: string) =>
        Effect.gen(function* () {
          yield* w.runtime.send({ chatId, clientId, text: "offer 10%" }, { personId: "local" })
          const row = (yield* w.store.turnByClientId(clientId))!
          yield* idle(w, chatId)
          return { outside: row.outside, person: yield* w.store.contactWroteIn(chatId) }
        })
      const recalled = Effect.map(w.store.recallMessages(null, "refund", { chatId: "elsewhere", after: 0 }, 10), (all) => all.map((m) => m.chatId))
      expect(yield* noted("note-1")).toEqual({ outside: true, person: true })
      expect(yield* recalled).toEqual([other.id])

      yield* takeBack(w.store, w.runtime, (yield* w.store.whatsappConversation(c.id))!)
      const task = yield* w.store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "local", parentId: chatId })
      expect(yield* w.store.contactWroteIn(task.id)).toBe(true)
      expect(yield* w.store.contactWroteIn(other.id)).toBe(false)
      expect(yield* noted("note-2")).toEqual({ outside: true, person: true })
      expect(yield* recalled).toEqual([other.id])
    })
  ))

test("the person answers in Zorel: the agent stops, their words go at once, and only their own screens are told", () => {
  const said: string[] = []
  return world(async (t) => { said.push(t.last); return said.length === 1 ? await t.call("zorel_whatsapp_send", { text: "Hi!" }) : "ok" }, (w) =>
    Effect.gen(function* () {
      const told = yield* PubSub.subscribe(changes)
      const { c } = yield* given(w)
      w.program().hears(MARIA, "hello")
      yield* oneCard(w)
      expect(yield* w.store.unreadWhatsapp(c)).toBe(1)

      const number = (yield* w.store.whatsappNumber(w.number))!
      yield* w.store.updateWhatsappNumber(w.number, { dailyMessages: 1, messagesToday: 1, day: number.day }) // the agent's limits are not the person's
      const paused = (yield* w.whatsapp.pause(c, number))!
      expect(paused.pausedUntil).toBeGreaterThan(Date.now() + 59 * 60_000)
      expect(yield* w.whatsapp.write(paused, "local", "I'm here, Maria")).toMatchObject({ state: "sent", agentId: null, personId: "local" })
      yield* until(() => Effect.map(card(w), (a) => a === undefined))
      yield* idle(w, c.chatId!)
      expect(w.program().sent().map((m) => m.text)).toEqual(["I'm here, Maria"])
      expect((yield* w.store.whatsappConversation(c.id))?.lastAt).toBeGreaterThan(c.lastAt!)
      expect(yield* PubSub.take(told)).toEqual({ list: "whatsapp", personId: "local" })

      yield* w.whatsapp.resume(c.id)
      w.program().hears(MARIA, "thanks")
      yield* until(() => Effect.sync(() => said.length === 2))
      expect(said[1]).toContain("The user:\n> I'm here, Maria")
    })
  )
})

test("linking: the code, a phone already here, another person's phone, and one unlinked on the phone", () =>
  world(() => "ok", (w) =>
    Effect.gen(function* () {
      expect(yield* w.store.whatsappNumber(w.number)).toMatchObject({ phone: "5511" })
      yield* given(w)
      const link = Effect.fnUntraced(function* (id: string) {
        yield* w.whatsapp.link(id)
        yield* until(() => Effect.sync(() => w.fake.of(id)?.asked.length === 1))
        return w.fake.of(id)!
      })
      const is = (id: string, state: object) => until(() => Effect.sync(() => Object.entries(state).every(([k, v]) => (w.whatsapp.now(id) as Record<string, unknown>)[k] === v)))

      const second = crypto.randomUUID()
      yield* w.store.addWhatsappNumber({ id: second, ownerId: "local", name: "Twice", createdAt: 2 })
      const p = yield* link(second)
      expect(p.asked[0]).toEqual({ method: "connect", params: { link: true } })
      p.say("qr", { code: "2@abc", expires: 99 })
      yield* until(() => Effect.sync(() => w.whatsapp.now(second).qr !== null))
      expect(w.whatsapp.now(second)).toEqual({ state: "linking", problem: null, qr: { code: "2@abc", expiresAt: 99 } })
      p.say("connected", { phone: "5511" })
      yield* is(second, { state: "stopped", problem: "taken" })
      expect(p.asked.at(-1)?.method).toBe("logout")
      expect((yield* w.store.whatsappNumber(second))?.phone).toBeNull()

      const timedOut = yield* link(second)
      timedOut.say("disconnected", { reason: "qr_timeout", retrying: false })
      yield* is(second, { state: "stopped", problem: "qr_timeout", qr: null })

      w.program().say("disconnected", { reason: "network", retrying: true })
      yield* is(w.number, { state: "connecting" })
      w.program().say("disconnected", { reason: "logged_out", retrying: false })
      yield* is(w.number, { state: "stopped", problem: "logged_out" })
      expect(yield* w.store.whatsappConversations(w.number)).toHaveLength(1)
      const back = yield* link(w.number)
      back.say("connected", { phone: "5599" }) // someone else's phone: none of what was here is theirs
      yield* is(w.number, { state: "connected" })
      expect(yield* w.store.whatsappConversations(w.number)).toEqual([])
    })
  ))

test("nothing it logs names a phone, a contact, a message or a code", () => {
  const lines: string[] = []
  const logger = Logger.make((o) => void lines.push(JSON.stringify(o.message) + String(o.cause)))
  return world(async ({ call }) => call("zorel_whatsapp_send", { text: "OUTTEXT" }), (w) =>
    Effect.gen(function* () {
      yield* given(w, true)
      const p = w.program()
      p.say("qr", { code: "QRSECRET", expires: 1 })
      p.say("unknown", { chat: MARIA })
      p.say("message", { chat: MARIA, text: "INTEXT" }) // a shape that doesn't fit
      p.say("connected", { phone: "5511" })
      p.hears(MARIA, "INTEXT")
      yield* until(() => Effect.sync(() => p.sent().length === 1))
      p.die()
      yield* until(() => Effect.sync(() => w.program() !== undefined && w.program() !== p))
      expect(lines.join("\n")).toContain("whatsapp: ")
      for (const secret of ["QRSECRET", "INTEXT", "OUTTEXT", "4821", "Maria"]) expect(lines.join("\n")).not.toContain(secret)
    }),
    Logger.layer([logger])
  )
})

const VOICE = await Bun.file(join(import.meta.dir, "../fixtures/voice.ogg")).arrayBuffer().then((b) => Buffer.from(b).toString("base64"))
const AUDIO = { ref: "sealed", seconds: 1, wave: [0, 50, 100] }
/** A speech model that is there, or not, and hears what `words` says. */
const speech = (words: () => Effect.Effect<string, SpeechFailed>, installed = () => true) =>
  Layer.succeed(Speech, { ready: () => Effect.sync(() => (installed() ? ("whisper-base" as const) : undefined)), hear: (_root, _id, samples) => (samples.length > 15_000 ? words() : Effect.succeed("cut off")) })

test("a voice message is turned into words on the way: the agent waits for them, and reads them as the contact's", () => {
  const heard: string[] = []
  const words = Promise.withResolvers<string>()
  return world(({ last }) => { heard.push(last); return "ok" }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w)
      w.fake.on.reply = (r) => (r.method === "audio" ? { result: { data: VOICE } } : undefined)
      w.program().hears(MARIA, "", { kind: "voice", id: "V1", audio: AUDIO })
      yield* until(() => Effect.sync(() => w.whatsapp.voiceOf(c.id, "V1") === "now"))
      for (const id of ["V2", "V3", "V4", "V5", "V6"]) w.program().hears(MARIA, "", { kind: "voice", id, audio: AUDIO })
      yield* until(() => Effect.sync(() => w.whatsapp.voiceOf(c.id, "V6") === "failed")) // five at once: it says so, to be asked for later
      w.program().hears(MARIA, "did you hear it?")
      yield* Effect.sleep("600 millis") // past the quiet time and the longest burst
      expect(heard).toEqual([])
      words.resolve("do you open\non Sunday?")
      yield* until(() => Effect.sync(() => heard.length === 1))
      expect(heard[0]).toContain("a voice message turned into text by this computer, which may get words wrong:\n> do you open\n> on Sunday?")
      expect(heard[0]).toContain("> did you hear it?")
      expect(w.whatsapp.voiceOf(c.id, "V1")).toBeNull()
      expect(w.program().asked.filter((r) => r.method === "audio").map((r) => r.params)).toEqual(Array(5).fill({ ref: "sealed" }))
    }), speech(() => Effect.promise(() => words.promise)))
})

test("a voice message that can't be heard stays a label, holds nothing up, and can be tried again", () => {
  const heard: string[] = []
  const logs: string[] = []
  let installed = false
  const logged = Logger.layer([Logger.make(({ message }) => void logs.push(String(message)))])
  return world(({ last }) => { heard.push(last); return "ok" }, (w) =>
    Effect.gen(function* () {
      const { c } = yield* given(w)
      const turn = (n: number) => Effect.andThen(until(() => Effect.sync(() => heard.length === n)), idle(w, c.chatId!))
      w.program().hears(MARIA, "", { kind: "voice", id: "V1", audio: AUDIO }) // no model
      yield* turn(1)
      expect(heard[0]).toContain("a voice message you can't open")
      expect(w.program().asked.some((r) => r.method === "audio")).toBe(false)
      expect(yield* w.whatsapp.hear({ numberId: w.number, conversationId: c.id, id: "V1", ref: "sealed" })).toBe(false)

      installed = true
      w.fake.on.reply = (r) => (r.method === "audio" ? { code: "failed" } : undefined)
      w.program().hears(MARIA, "", { kind: "audio", id: "V2", audio: AUDIO })
      yield* turn(2)
      expect(w.whatsapp.voiceOf(c.id, "V2")).toBe("failed")
      expect(heard[1]).toContain("an audio file you can't open")
      expect(logs.join()).toContain("couldn't be heard")
      expect(logs.join()).not.toContain("5511")

      w.fake.on.reply = (r) => (r.method === "audio" ? { result: { data: VOICE } } : undefined)
      expect(yield* w.whatsapp.hear({ numberId: w.number, conversationId: c.id, id: "V1", ref: "sealed" })).toBe(true)
      yield* until(() => Effect.map(w.store.whatsappMessage(c.id, "V1"), (x) => x?.text === "good morning"))
      expect(heard).toHaveLength(2) // the agent reads it with what comes next
      w.program().hears(MARIA, "so?")
      yield* turn(3)
      expect(heard[2]).toContain("> good morning")
    }), Layer.merge(speech(() => Effect.succeed("good morning"), () => installed), logged))
})

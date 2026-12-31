import { expect, setSystemTime, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Actor, People } from "#server/access/access"
import { Store } from "#server/db"
import { dayStarts } from "#server/routines/routines"
import { noteActivity } from "#server/routines/time-profile"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { askOnTelegram, call, newPairingCode, parseCard, TelegramChannel, telegramUsers } from "./telegram"

test("parseCard (spec 013): a card's button, nothing else", () => {
  const id = "0b6a1f3e-58c4-4c39-9f5e-6f7f2d1c9a10"
  expect(parseCard(`ap:${id}:y`)).toEqual({ id, approve: true })
  expect(parseCard(`ap:${id}:n`)).toEqual({ id, approve: false })
  expect(parseCard(`ap:${id}:x`)).toBeUndefined()
  expect(parseCard("ap:../../etc:y")).toBeUndefined()
  expect(parseCard(undefined)).toBeUndefined()
})

test("a failed call says why in Telegram's words, or that there was no answer, and never shows the bot's token", async () => {
  const token = "123:secret-token"
  const said = (limit?: number) => Effect.runPromise(Effect.flip(call(token, "getMe", {}, limit)))
  const replies = [() => Response.json({ ok: false, description: "Unauthorized" }, { status: 401 }), () => new Response("<html>", { status: 502 }), () => Bun.sleep(2000).then(() => Response.json({ ok: true }))]
  const fake = Bun.serve({ port: 0, fetch: () => replies.shift()!() })
  process.env.ZOREL_TELEGRAM_API = `http://localhost:${fake.port}`
  try {
    const errors = [await said(), await said(), await said(50)]
    await fake.stop(true)
    errors.push(await said())
    expect(errors.map((e) => e.message)).toEqual(["Telegram getMe: Unauthorized", "Telegram getMe: no answer (DecodeError)", "Telegram getMe: no answer (TimeoutError)", "Telegram getMe: no answer (TransportError)"])
    expect(Bun.inspect(errors) + errors.map(String).join()).not.toContain("secret-token")
  } finally {
    delete process.env.ZOREL_TELEGRAM_API
    await fake.stop(true)
  }
})

test("a paired account is one person's: the brief, a card and a yes are only theirs", async () => {
  const sent: Array<{ chat_id: number; text: string }> = []
  const answers: string[] = []
  let inbox: unknown[] = []
  const fake = Bun.serve({
    port: 0,
    async fetch(req) {
      const method = new URL(req.url).pathname.split("/").pop()
      const body = (await req.json()) as { chat_id: number; text: string }
      if (method === "sendMessage") sent.push({ chat_id: body.chat_id, text: body.text })
      if (method === "answerCallbackQuery") answers.push(body.text)
      if (method !== "getUpdates") return Response.json({ ok: true, result: true })
      const result = inbox
      inbox = []
      if (!result.length) await Bun.sleep(10)
      return Response.json({ ok: true, result })
    }
  })
  process.env.ZOREL_TELEGRAM_API = `http://localhost:${fake.port}`
  const roles: Record<string, "owner" | "admin"> = { ana: "owner", bia: "admin" }
  const decided: Array<{ id: string; by: string }> = []
  const runtime = Layer.succeed(Runtime, { paused: () => false, decide: (id: string) => Effect.map(Actor, (me) => void decided.push({ id, by: me.id })) } as never)
  const until = (done: () => boolean) => Effect.gen(function* () {
    while (!done()) yield* Effect.sleep("5 millis")
  }).pipe(Effect.timeout("3 seconds"))
  const program = Effect.gen(function* () {
    const store = yield* Store
    // 7 was paired before accounts had a person, 3's person left the team: neither is anyone's here.
    yield* store.setPreference("telegramUsers", JSON.stringify([7, { id: 1, personId: "ana" }, { id: 3, personId: "gone" }]))
    const { code } = newPairingCode("bia")
    inbox = [{ update_id: 1, message: { text: `/pair ${code}`, chat: { id: 2 }, from: { id: 2 } } }]
    yield* until(() => sent.length > 0)
    expect((yield* telegramUsers).map((u) => [u.account, u.id])).toEqual([[1, "ana"], [2, "bia"]])
    sent.length = 0

    const agent = yield* store.createAgent({ name: "Atlas", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "bia" })
    const routine = yield* store.createRoutine({ agentId: agent.id, chatId: chat.id, name: "Payroll", prompt: "p", cron: null, token: null, nextRunAt: null, watch: null, delivery: { channels: ["telegram"] } })
    const run = yield* store.addRun({ routineId: routine.id, trigger: "now", state: "done" })
    setSystemTime(new Date(Math.max(Date.now(), run.createdAt + 1))) // the store's clock runs a little ahead after quick writes (repo/shared.ts now)
    yield* store.updateRun(run.id, { outcome: "something", summary: "Salaries are out", endedAt: Date.now() })
    yield* noteActivity(store)
    yield* dayStarts as Effect.Effect<void, never, Store | Runtime | Secrets>
    expect(sent.map((s) => [s.chat_id, s.text.includes("Salaries are out")])).toEqual([[2, true]])
    sent.length = 0

    const turn = yield* store.enqueueTurn({ chatId: chat.id, agentId: agent.id, model: "x/y", clientId: null, depth: 0, personId: "bia" })
    const card = yield* store.addApproval({ chatId: chat.id, turnId: turn.id, stepId: null, agentId: agent.id, kind: "tool", tool: "t", summary: "Pay everyone", args: "", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 })
    yield* askOnTelegram(card)
    expect(sent.map((s) => s.chat_id)).toEqual([2])
    const tap = (update_id: number, id: number) => ({ update_id, callback_query: { id: String(update_id), from: { id }, data: `ap:${card.id}:y` } })
    inbox = [tap(2, 1), tap(3, 7), tap(4, 2)]
    yield* until(() => answers.length === 3)
    expect(answers).toEqual(["Already answered or expired.", "This isn't yours to answer.", "Done: yes."])
    expect(decided).toEqual([{ id: card.id, by: "bia" }])
  })
  try {
    const services = Layer.mergeAll(runtime, Secrets.memory({ TELEGRAM_BOT_TOKEN: "1:x" }), Store.layer(":memory:"), Layer.succeed(People, { exists: (id) => id in roles, role: (id) => roles[id] }))
    await Effect.runPromise(program.pipe(Effect.provide(Layer.provideMerge(TelegramChannel, services))))
  } finally {
    setSystemTime()
    delete process.env.ZOREL_TELEGRAM_API
    await fake.stop(true)
  }
})

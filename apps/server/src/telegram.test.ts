import { expect, test } from "bun:test"
import { Effect } from "effect"
import { call, parseCard } from "./telegram.ts"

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

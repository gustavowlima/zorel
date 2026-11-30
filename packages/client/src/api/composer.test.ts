import { expect, test } from "bun:test"
import { createClient, type Transport } from "../client.ts"
import { composerApi } from "./composer.ts"

const calls: Array<[string, unknown]> = []
const api = (answer: unknown) => {
  calls.length = 0
  const transport: Transport = {
    request: async (method, path, body) => (calls.push([`${method} ${path}`, body]), answer),
    rpc: async (tag, payload) => (calls.push([tag, payload]), answer),
    stream: () => () => {}
  }
  return composerApi(createClient(transport))
}

test("a send carries the attachment ids only when there are some", async () => {
  const composer = api({ turnId: "t1" })
  expect(await composer.send({ chatId: "c1", clientId: "web-12345678", text: "hi" })).toEqual({ turnId: "t1" })
  expect(calls[0]).toEqual(["send", { chatId: "c1", clientId: "web-12345678", text: "hi" }])
  await composer.send({ chatId: "c1", clientId: "web-12345678", text: "hi", attachmentIds: ["a1"] })
  expect(calls[1]?.[1]).toMatchObject({ attachmentIds: ["a1"] })
})

test("steer says whether the message joined the running reply", async () => {
  const composer = api({ joined: true })
  expect(await composer.steer("c1", "now")).toEqual({ joined: true })
  expect(calls[0]).toEqual(["steer", { chatId: "c1", text: "now" }])
})

test("interrupt names the turn only when one is given", async () => {
  const composer = api({})
  await composer.interrupt("c1")
  await composer.interrupt("c1", "t9")
  expect(calls).toEqual([
    ["interrupt", { chatId: "c1" }],
    ["interrupt", { chatId: "c1", turnId: "t9" }]
  ])
})

test("the commands of a chat come from its own endpoint", async () => {
  const composer = api([{ name: "compact", description: "Fold", argumentHint: null }])
  expect((await composer.commands("c 1"))[0]?.name).toBe("compact")
  expect(calls[0]?.[0]).toBe("GET /api/chats/c%201/commands")
})

test("an upload's answer that is not an attachment fails loudly", () => {
  const composer = api({})
  expect(() => composer.attachment({ id: "x" })).toThrow()
  expect(composer.attachment({ id: "a1", name: "p.png", mime: "image/png", size: 3 }).name).toBe("p.png")
})

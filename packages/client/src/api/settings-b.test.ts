import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index.ts"

const fake = (answers: Record<string, unknown>, sent: Array<[string, string, unknown]> = []): Transport => ({
  request: async (method, path, body) => {
    sent.push([method, path, body])
    const answer = answers[`${method} ${path}`]
    if (answer instanceof Error) throw answer
    return answer ?? null
  },
  rpc: async () => ({}),
  stream: () => () => {}
})

test("a phone list decodes with the fields a newer or older engine leaves out", async () => {
  const engine = createEngine(fake({ "GET /api/phone/devices": { devices: [{ id: "ip", name: "iPhone", kind: "phone", model: "iPhone 15", extra: 1 }, { id: "mac", name: "Mac" }] } }))
  const { devices } = await engine.settingsB.devices(true)
  expect(devices.map((d) => d.kind)).toEqual(["phone", undefined]) // no kind: a computer
})

test("the desktop's phone link and a team server answer different paths", async () => {
  const sent: Array<[string, string, unknown]> = []
  const engine = createEngine(fake({ "GET /api/devices": { devices: [] }, "DELETE /api/phone/devices/a%2Fb": null }, sent))
  await engine.settingsB.devices(false)
  await engine.settingsB.revokeDevice("a/b", true)
  expect(sent.map((s) => `${s[0]} ${s[1]}`)).toEqual(["GET /api/devices", "DELETE /api/phone/devices/a%2Fb"])
})

test("a computer with no network address rejects with the engine's body", async () => {
  const failure = new Error(JSON.stringify({ error: "no_network" }))
  const engine = createEngine(fake({ "POST /api/phone/pairing": failure }))
  const error = await engine.settingsB.phonePairing("Work phone").catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toEqual({ error: "no_network" })
})

test("a pairing answer without a QR still decodes (older servers)", async () => {
  const engine = createEngine(fake({ "POST /api/phone/pairing": { code: "K7Q4-M2XB-9TRD" } }))
  expect((await engine.settingsB.phonePairing(null)).code).toBe("K7Q4-M2XB-9TRD")
})

test("a team answer the contract does not know fails loudly", async () => {
  const engine = createEngine(fake({ "GET /api/team": { nope: 1 } }))
  await expect(engine.settingsB.team()).rejects.toBeInstanceOf(EngineError)
})

test("a file skill is picked with or without agents, and a skill is patched by id", async () => {
  const sent: Array<[string, string, unknown]> = []
  const engine = createEngine(fake({ "PATCH /api/skills/files": [], "PATCH /api/memories/m%201": { id: "m 1", scope: "user", kind: "skill", title: "t", text: "x", state: "active", origin: "manual", chatId: null, createdAt: 1, confirmedAt: 1 } }, sent))
  await engine.settingsB.pickFileSkill("/a/SKILL.md", true)
  await engine.settingsB.pickFileSkill("/a/SKILL.md", true, ["a1"])
  await engine.settingsB.patchSkill("m 1", { state: "forgotten" })
  expect(sent.map((s) => s[2])).toEqual([{ path: "/a/SKILL.md", enabled: true }, { path: "/a/SKILL.md", enabled: true, agents: ["a1"] }, { state: "forgotten" }])
})

test("connectors: a server is created and tested through its id", async () => {
  const sent: Array<[string, string, unknown]> = []
  const engine = createEngine(fake({ "GET /api/mcp/s1/tools": { tools: [{ name: "x", description: "d", cls: "read" }], error: null }, "POST /api/mcp/s1/sign-in": { authorizeUrl: null } }, sent))
  expect((await engine.settingsB.testServer("s1")).tools[0]?.cls).toBe("read")
  expect((await engine.settingsB.signInServer("s1")).authorizeUrl).toBeNull()
})

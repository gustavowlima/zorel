import { expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { isTeams, mayManage, mayUse, reach, revokeOf } from "./connections"
import { Store } from "#server/db"
import { forgetConnector, hasOwnEnv, mcpEnv, mcpEnvName, oauthKey, Secrets } from "#server/secrets"

const server = (name: string, ownerId: string | null) => ({ projectId: null, name, command: "", args: [] as string[], url: `https://${name}.test/mcp`, envKeys: [] as string[], mode: "read" as const, auth: "none" as const, enabled: true, ownerId })

test("the policy: the team's is everyone's to use and an admin's to manage; a person's own is theirs alone", () => {
  const team = { ownerId: null }
  const bias = { ownerId: "bia" }
  expect([isTeams(team), isTeams(bias)]).toEqual([true, false])
  expect([mayUse(team, "ana"), mayUse(bias, "bia"), mayUse(bias, "ana")]).toEqual([true, true, false])
  expect([mayManage(team, { id: "ana", role: "member" }), mayManage(team, { id: "ana", role: "admin" }), mayManage(team, { id: "ana", role: "owner" })]).toEqual([false, true, true])
  // An admin does not manage another person's own connector, nor does the owner.
  expect([mayManage(bias, { id: "bia", role: "member" }), mayManage(bias, { id: "ana", role: "admin" }), mayManage(bias, { id: "ana", role: "owner" })]).toEqual([true, false, false])
})

test("the scoped lookups never return another person's connector", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const team = yield* store.createMcpServer({ ...server("team", null) })
    const bia = yield* store.createMcpServer({ ...server("bia", "bia") })
    const ana = yield* store.createMcpServer({ ...server("ana", "ana") })
    expect((yield* store.mcpServersOf("bia")).map((s) => s.id).sort()).toEqual([team.id, bia.id].sort())
    expect((yield* store.mcpServersFor(null, "ana")).map((s) => s.id).sort()).toEqual([team.id, ana.id].sort())
    expect(yield* store.mcpServerOf(bia.id, "ana")).toBeUndefined()
    expect((yield* store.mcpServerOf(team.id, "ana"))?.id).toBe(team.id)
    expect((yield* store.mcpServersOf("nobody")).map((s) => s.id)).toEqual([team.id])
  }).pipe(Effect.provide(Store.layer(":memory:"))))))

test("when a person leaves, their own connectors and every sign-in of theirs go; the team's connector and others' sign-ins stay", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const team = yield* store.createMcpServer({ ...server("team", null) })
    const bia = yield* store.createMcpServer({ ...server("bia", "bia") })
    const ana = yield* store.createMcpServer({ ...server("ana", "ana") })
    for (const [name, value] of [[mcpEnvName(bia.id), '{"KEY":"b"}'], [oauthKey(bia.id, "bia"), "t1"], [oauthKey(team.id, "bia"), "t2"], [oauthKey(team.id, "ana"), "t3"], [mcpEnvName(ana.id), '{"KEY":"a"}']] as const) yield* secrets.set(name, value)

    yield* revokeOf("bia")

    expect((yield* store.unscopedMcpServers()).map((s) => s.name).sort()).toEqual(["ana", "team"])
    expect([mcpEnvName(bia.id), oauthKey(bia.id, "bia"), oauthKey(team.id, "bia")].map((n) => secrets.get(n))).toEqual([undefined, undefined, undefined])
    expect([oauthKey(team.id, "ana"), mcpEnvName(ana.id)].map((n) => secrets.get(n))).toEqual(["t3", '{"KEY":"a"}'])
  }).pipe(Effect.provide(Layer.mergeAll(Store.layer(":memory:"), Secrets.memory()))))))

test("a person's own connector in a shared channel: hidden from a turn no person asked, asking when its person did; the team's and private chats as ever", () => {
  const team = { ownerId: null }
  const hers = { ownerId: "bia" }
  const priv = { visibility: "private" as const }
  const shared = { visibility: "shared" as const }
  expect([reach(team, shared, true), reach(team, shared, false), reach(team, priv, false)]).toEqual(["open", "open", "open"])
  expect([reach(hers, priv, true), reach(hers, priv, false)]).toEqual(["open", "open"]) // a routine in her own chat speaks for her
  expect([reach(hers, shared, true), reach(hers, shared, false)]).toEqual(["ask", "hidden"])
})

test("a connection is each person's own: their key, else the shared set; leaving or removing forgets theirs", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const team = yield* store.createMcpServer({ ...server("team", null) })
    yield* secrets.set(mcpEnvName(team.id, "ana"), '{"KEY":"ana"}')
    yield* secrets.set(mcpEnvName(team.id, "bia"), '{"KEY":"bia"}')
    expect([mcpEnv(secrets, team.id, "ana"), mcpEnv(secrets, team.id, "bia"), mcpEnv(secrets, team.id, "cris")]).toEqual([{ KEY: "ana" }, { KEY: "bia" }, {}])
    expect([hasOwnEnv(secrets, team.id, "ana"), hasOwnEnv(secrets, team.id, "cris")]).toEqual([true, false])
    yield* secrets.set(mcpEnvName(team.id), '{"KEY":"shared"}') // what it was created with before each person had theirs
    expect(mcpEnv(secrets, team.id, "cris")).toEqual({ KEY: "shared" })
    yield* revokeOf("bia")
    expect([mcpEnv(secrets, team.id, "ana"), mcpEnv(secrets, team.id, "bia")]).toEqual([{ KEY: "ana" }, { KEY: "shared" }])
    yield* forgetConnector(secrets, team.id)
    expect(secrets.names().filter((n) => n.startsWith(`mcp:${team.id}`))).toEqual([])
  }).pipe(Effect.provide(Layer.mergeAll(Store.layer(":memory:"), Secrets.memory()))))))

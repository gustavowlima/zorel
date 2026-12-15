import { expect, test } from "bun:test"
import { createClient, EngineError, type Transport } from "../client.ts"
import { agentsApi } from "./agents.ts"

const agent = {
  id: "a1", name: "Duda", title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null,
  failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month",
  replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0
}
const sent: Array<[string, string, unknown]> = []
const api = (answer: unknown) => agentsApi(createClient({ request: async (m, p, b) => (sent.push([m, p, b]), answer), rpc: async () => [], stream: () => () => {} } as Transport))

test("an edit is a PATCH of the changed fields and answers the agent", async () => {
  const a = await api(agent).update("a1", { color: "coral" })
  expect(a.name).toBe("Duda")
  expect(sent.at(-1)).toEqual(["PATCH", "/api/agents/a1", { color: "coral" }])
})

test("restoring a version POSTs its number", async () => {
  await api(agent).restore("a1", 3)
  expect(sent.at(-1)?.[1]).toBe("/api/agents/a1/versions/3/restore")
})

test("an agent the contract does not know fails loudly", async () => {
  await expect(api([{ ...agent, access: "root" }]).list()).rejects.toBeInstanceOf(EngineError)
})

test("a draft POSTs the request with the previous draft and the locked fields, and answers the checked agents", async () => {
  const drafted = { name: "Rita", title: "Revisora", description: "", instructions: "Review.", model: "claude-cli/sonnet", effort: null, access: "workspace", permissions: { web: true, browser: false, grants: {}, always: [] }, reason: "" }
  const input = { request: "revisar PRs", model: "claude-cli/sonnet", locked: { name: "Rita" } }
  expect((await api({ agents: [drafted] }).draft(input)).agents[0]?.name).toBe("Rita")
  expect(sent.at(-1)).toEqual(["POST", "/api/agents/draft", input])
  await expect(api({ agents: [{ ...drafted, access: "root" }] }).draft(input)).rejects.toBeInstanceOf(EngineError)
})

test("improving instructions sends only the generation model and text", async () => {
  const input = { model: "claude-cli/sonnet", instructions: "Plan." }
  expect(await api({ instructions: "Draft a plan." }).improveInstructions(input)).toEqual({ instructions: "Draft a plan." })
  expect(sent.at(-1)).toEqual(["POST", "/api/agents/improve-instructions", input])
})

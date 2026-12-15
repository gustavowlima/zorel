import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index.ts"

const make = (answer: (method: string, path: string, body?: unknown) => unknown) => {
  const sent: Array<{ method: string; path: string; body?: unknown }> = []
  const transport: Transport = {
    request: async (method, path, body) => {
      sent.push({ method, path, body })
      return answer(method, path, body)
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  return { sent, engine: createEngine(transport) }
}

test("the CLIs on this computer decode with their version (null: not installed)", async () => {
  const { engine } = make(() => [{ id: "claude", name: "Claude Code", version: "2.1.0", latest: null, keeper: "self", behind: false, update: false }, { id: "antigravity", name: "Antigravity", version: null, latest: null, keeper: "zorel", behind: false, update: false }])
  const cli = await engine.onboarding.cli()
  expect(cli.map((c) => c.version)).toEqual(["2.1.0", null])
})

test("an install that fails reaches the page with the engine's reason", async () => {
  const failing = createEngine({
    request: async () => {
      throw new Error(JSON.stringify({ _tag: "zorel/CliInstallFailed", message: "Couldn't install Claude Code: npm is missing." }))
    },
    rpc: async () => [],
    stream: () => () => {}
  })
  const error = await failing.onboarding.install("claude").catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toMatchObject({ message: "Couldn't install Claude Code: npm is missing." })
})

test("a sign-in answers with the page to open, and finishing sends the agent, the project and the suggestions answer", async () => {
  const agent = { id: "a1", projectId: null, name: "Duda", title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "full", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0 }
  const { engine, sent } = make((method, path) => {
    if (path.endsWith("/login")) return { url: "https://example.test/login" }
    if (path === "/api/projects") return { id: "p1", name: "loja", brief: "", path: "/work/loja", agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0 }
    if (path === "/api/suggestions/setting") return { enabled: false }
    return agent
  })
  expect((await engine.onboarding.signIn("acc")).url).toBe("https://example.test/login")
  await engine.onboarding.createProject({ name: "loja", brief: "", path: "/work/loja" })
  await engine.onboarding.createAgent({ name: "Duda", title: "", description: "", instructions: "x", model: "claude-cli/sonnet", accountId: null, effort: null, access: "full", color: null })
  await engine.onboarding.setSuggestions(false)
  expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(["POST /api/accounts/acc/login", "POST /api/projects", "POST /api/agents", "PUT /api/suggestions/setting"])
  expect(sent[3]?.body).toEqual({ enabled: false })
})

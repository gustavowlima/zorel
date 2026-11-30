import { expect, test } from "bun:test"
import { createEngine, type Transport } from "../index.ts"
import { auditQuery } from "./settings.ts"

const fake = (answer: (method: string, path: string, body?: unknown) => unknown, seen: Array<[string, string, unknown]> = []): Transport => ({
  request: async (method, path, body) => {
    seen.push([method, path, body])
    return answer(method, path, body)
  },
  rpc: async () => [],
  stream: () => () => {}
})

test("the audit query carries only what narrows the log", () => {
  expect(auditQuery({})).toBe("")
  expect(auditQuery({ kind: "all", q: "  " })).toBe("")
  expect(auditQuery({ kind: "tools", q: "git hub", from: 10, to: 20, page: 2 })).toBe("?kind=tools&q=git%20hub&from=10&to=20&page=2")
  expect(auditQuery({ page: 0 })).toBe("")
})

test("accounts are read and a sign-in answers with the page to open", async () => {
  const seen: Array<[string, string, unknown]> = []
  const account = { id: "a1", label: "Claude", kind: "subscription", provider: "claude", isDefault: true, installed: true, loggedIn: false, identity: null, loggingIn: false, limitedUntil: null, usage: null, createdAt: 1 }
  const engine = createEngine(
    fake((method, path) => (path === "/api/accounts" ? [account] : path.endsWith("/login") ? { url: "https://x.test/login", output: "code ABCD-1234" } : undefined), seen)
  )
  expect((await engine.settings.accounts())[0]?.label).toBe("Claude")
  expect(await engine.settings.signIn("a1")).toEqual({ url: "https://x.test/login", output: "code ABCD-1234" })
  expect(seen.at(-1)?.[1]).toBe("/api/accounts/a1/login")
})

test("a route that answers nothing is not an error", async () => {
  const engine = createEngine(fake(() => null))
  await engine.settings.setKey("OPENAI_API_KEY", "")
  await engine.settings.openComputerFolder("a1")
})

test("the CLI list asks the sources only when told to", async () => {
  const seen: Array<[string, string, unknown]> = []
  const engine = createEngine(fake(() => [], seen))
  await engine.settings.clis()
  await engine.settings.clis(true)
  expect(seen.map((s) => s[1])).toEqual(["/api/cli", "/api/cli?fresh=1"])
})

test("a storage report that the contract does not know fails loudly", async () => {
  const engine = createEngine(fake(() => ({ total: "big" })))
  await expect(engine.settings.storage()).rejects.toThrow()
})

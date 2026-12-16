import { expect, test } from "bun:test"
import { Effect } from "effect"
import { accountOf, finishSignIn, forgetsTokens, isSignedIn, McpOAuth } from "./oauth.ts"
import { oauthKey, type SecretStore } from "./secrets.ts"

const memory = (): SecretStore => {
  const m = new Map<string, string>()
  return { get: (n) => m.get(n), set: (n, v) => Effect.sync(() => void (v ? m.set(n, v) : m.delete(n))), fromEnv: () => false, names: () => [...m.keys()] }
}
const url = () => Effect.succeed("https://example.invalid/mcp")

test("the callback only accepts a state Zorel issued, once", async () => {
  const secrets = memory()
  await expect(Effect.runPromise(finishSignIn(secrets, "made-up", "code", url))).rejects.toThrow("expired")
  const state = new McpOAuth(secrets, "s1", "local").state()
  // Issued: gets past the state check (then fails reaching the fake service).
  await expect(Effect.runPromise(finishSignIn(secrets, state, "code", url))).rejects.not.toThrow("expired")
  await expect(Effect.runPromise(finishSignIn(secrets, state, "code", url))).rejects.toThrow("expired") // single use
})

test("tokens live in the secret store, per server", async () => {
  const secrets = memory()
  await new McpOAuth(secrets, "s1", "local").saveTokens({ access_token: "a", token_type: "bearer" })
  expect(isSignedIn(secrets, "s1", "local")).toBe(true)
  expect(isSignedIn(secrets, "s2", "local")).toBe(false)
  await new McpOAuth(secrets, "s1", "local").invalidateCredentials("tokens")
  expect(isSignedIn(secrets, "s1", "local")).toBe(false)
})

test("editing a connector forgets its tokens only when the address changes or it leaves OAuth", async () => {
  const oauth = { url: "https://mcp.example.invalid/mcp", auth: "oauth" as const }
  expect(forgetsTokens(oauth, { ...oauth, url: "https://other.example.invalid/mcp" })).toBe(true) // another service
  expect(forgetsTokens(oauth, { url: oauth.url, auth: "none" })).toBe(true) // left OAuth
  expect(forgetsTokens(oauth, oauth)).toBe(false) // same address, still OAuth: keep the sign-in
  expect(forgetsTokens({ url: oauth.url, auth: "none" }, { url: oauth.url, auth: "oauth" })).toBe(false) // nothing stored to forget
  expect(forgetsTokens({ url: "", auth: "none" }, { url: "", auth: "none" })).toBe(false) // local server, command edited
})

// Spec 030 (D12): every person signs in with their own account; one person's tokens never serve another.
test("a sign-in belongs to one person; the local person keeps the old key", async () => {
  const secrets = memory()
  const payload = Buffer.from(JSON.stringify({ email: "ana@empresa.com.br" })).toString("base64url")
  await new McpOAuth(secrets, "notion", "ana").saveTokens({ access_token: "a", token_type: "bearer", id_token: `h.${payload}.s` } as never)
  expect(isSignedIn(secrets, "notion", "ana")).toBe(true)
  expect(isSignedIn(secrets, "notion", "rui")).toBe(false)
  expect(isSignedIn(secrets, "notion", "local")).toBe(false)
  expect(accountOf(secrets, "notion", "ana")).toBe("ana@empresa.com.br")
  expect(oauthKey("notion", "local")).toBe("mcp-oauth:notion")
  expect(oauthKey("notion", "ana")).toBe("mcp-oauth:notion@ana")
})

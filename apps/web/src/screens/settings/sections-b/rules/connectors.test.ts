import { expect, test } from "vitest"
import { accountBody, accountLabel, accountsOf, accountTaken, CATALOG, catalogBody, catalogOf, connectedOf, connectorBody, customServers, hiddenInReadMode, mayManageConnector, parsePasted, rowState, withScope } from "./connectors"

const server = (over: object) => ({ id: "s1", projectId: null, name: "x", command: "", args: [], url: "", envKeys: [], mode: "approve", auth: "none", enabled: true, createdAt: 0, ...over }) as never

test("a connector is created with its project or for every chat", () => {
  const body = connectorBody({ kind: "local", name: "docs", target: "npx -y docs", env: "TOKEN=abc" }, "p1")
  expect(body.projectId).toBe("p1")
  expect(body.command).toBe("npx")
  expect(body.args).toEqual(["-y", "docs"])
  expect(body.env.TOKEN).toBe("abc")
  const remote = (kind: "open" | "key" | "oauth") => ({ kind, name: "web", target: "https://a.test/mcp", env: "Authorization=Bearer x" })
  const global = connectorBody(remote("open"), null)
  expect(global.projectId).toBeNull() // no project: every chat's
  expect(global.url).toBe("https://a.test/mcp")
  expect(global.auth).toBe("none")
  expect(global.env).toEqual({}) // no key asked: no headers
  expect(connectorBody(remote("key"), null).env.Authorization).toBe("Bearer x")
  const signed = connectorBody(remote("oauth"), null)
  expect(signed.auth).toBe("oauth")
  expect(signed.env).toEqual({}) // a sign-in carries no key
})

test("a copied mcp config fills the form and anything else is refused", () => {
  const found = parsePasted('{"mcpServers":{"fs":{"command":"npx","args":["-y","fs-mcp"],"env":{"ROOT":"~/dev"}}}}')
  expect(found).toEqual({ kind: "local", name: "fs", target: "npx -y fs-mcp", env: "ROOT=~/dev" })
  const keyed = parsePasted('{"doop":{"url":"https://mcp.test/mcp","headers":{"Authorization":"Bearer k"}}}')
  expect([keyed?.kind, keyed?.env]).toEqual(["key", "Authorization=Bearer k"])
  expect(parsePasted('{"mcpServers":{"web":{"url":"https://a.test/sse"}}}')?.kind).toBe("open")
  expect(parsePasted("not json")).toBeUndefined()
  expect(parsePasted('{"mcpServers":{}}')).toBeUndefined()
})

test("a read-only server hides the tools that would write", () => {
  expect(hiddenInReadMode(true, "read")).toBe(false)
  expect(hiddenInReadMode(true, "write")).toBe(true)
  expect(hiddenInReadMode(true, "sensitive")).toBe(true)
  expect(hiddenInReadMode(false, "write")).toBe(false) // other modes show every tool
})

test("a server is recognised as the catalog's by its address or its command", () => {
  expect(catalogOf(server({ url: "https://mcp.notion.com/mcp" }))?.id).toBe("notion")
  expect(catalogOf(server({ command: "npx", args: ["-y", "@playwright/mcp@latest"] }))?.id).toBe("playwright")
  expect(catalogOf(server({ url: "https://mine.test/mcp" }))).toBeUndefined()
  expect(CATALOG).toHaveLength(23)
  const list = [server({ id: "a", url: "https://mcp.notion.com/mcp" }), server({ id: "b", url: "https://mine.test/mcp" }), server({ id: "c", url: "https://mine.test/other", projectId: "p1" })]
  expect(customServers(list).map((s) => s.id)).toEqual(["b"]) // a project's own are on its page
  expect(connectedOf(list, CATALOG.find((c) => c.id === "notion")!)?.id).toBe("a")
})

test("connecting from the catalog: a key goes as a bearer header, a command is split", () => {
  const github = CATALOG.find((c) => c.id === "github")!
  expect(catalogBody(github, " ghp_x ").env).toEqual({ Authorization: "Bearer ghp_x" })
  expect(catalogBody(github).env).toEqual({})
  const playwright = catalogBody(CATALOG.find((c) => c.id === "playwright")!)
  expect([playwright.command, playwright.args, playwright.url]).toEqual(["npx", ["-y", "@playwright/mcp@latest"], ""])
  expect(catalogBody(CATALOG.find((c) => c.id === "linear")!).auth).toBe("oauth")
  expect(catalogBody(github).mode).toBe("approve")
})

test("a row says waiting, sign in again, finish setup or connected", () => {
  const oauth = { id: "s1", auth: "oauth" } as const
  expect(rowState(oauth, { signedIn: [], refused: [] }, "s1")).toBe("waiting")
  expect(rowState(oauth, { signedIn: ["s1"], refused: ["s1"] }, undefined)).toBe("attention")
  expect(rowState(oauth, { signedIn: [], refused: [] }, undefined)).toBe("notSignedIn")
  expect(rowState(oauth, { signedIn: ["s1"], refused: [] }, undefined)).toBe("connected")
  expect(rowState({ id: "s2", auth: "none" }, { signedIn: [], refused: [] }, undefined)).toBe("connected")
  const key = { id: "s3", auth: "none", envKeys: ["Authorization"] } as const // each person connects with their own key
  expect(rowState(key, { signedIn: [], refused: [] }, undefined)).toBe("notSignedIn")
  expect(rowState(key, { signedIn: ["s3"], refused: [] }, undefined)).toBe("connected")
})

test("a connector is made as the team's unless it is the person's own; the team's is an admin's to manage", () => {
  const body = catalogBody(CATALOG[0]!)
  expect(withScope(body, false)).toBe(body)
  expect(withScope(body, true)).toEqual({ ...body, personal: true })
  const team = { ownerId: null }
  const hers = { ownerId: "ana" }
  expect([mayManageConnector(team, { id: "ana", role: "member" }), mayManageConnector(team, { id: "ana", role: "admin" }), mayManageConnector(team, { id: "ana", role: "owner" })]).toEqual([false, true, true])
  expect([mayManageConnector(hers, { id: "ana", role: "member" }), mayManageConnector(hers, { id: "bia", role: "admin" }), mayManageConnector(hers, { id: "bia", role: "owner" })]).toEqual([true, false, false])
})

test("a service's accounts: the person's before the team's, each with its name, and no two with the same", () => {
  const github = CATALOG.find((c) => c.id === "github")!
  const gh = (id: string, name: string, over: object = {}) => server({ id, name, url: github.url, ownerId: "ana", ...over }) as Parameters<typeof accountsOf>[0][number]
  const main = gh("a", "GitHub", { createdAt: 1 })
  const work = gh("b", "GitHub · Work", { createdAt: 2 })
  const list = [gh("t", "GitHub", { ownerId: null }), work, main, gh("p", "GitHub", { projectId: "p1" }), server({ id: "x", url: "https://mine.test" })]
  expect(accountsOf(list, github).map((s) => s.id)).toEqual(["a", "b", "t"]) // a project's own is on its page
  expect([accountLabel(github, main), accountLabel(github, work), accountLabel(github, gh("c", "Acme"))]).toEqual([undefined, "Work", "Acme"])
  expect([accountTaken([main, work], github, " work "), accountTaken([main, work], github, "Home"), accountTaken([main, work], github, "Work", "b")]).toEqual([true, false, false])
  expect(accountBody(github, " Home ", "k")).toEqual({ ...catalogBody(github, "k"), name: "GitHub · Home" })
})

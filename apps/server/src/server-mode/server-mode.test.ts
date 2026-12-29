import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { Effect } from "effect"
import { fileVault } from "#server/secrets"
import { answersAll, serverModeFrom } from "./server-mode"

test("server mode: off unless asked; needs an https public URL (http only for this machine); listen address parsed", () => {
  expect(serverModeFrom({})).toBeUndefined()
  expect(() => serverModeFrom({ ZOREL_SERVER: "1" })).toThrow("ZOREL_PUBLIC_URL is required")
  expect(() => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "http://zorel.example" })).toThrow("must be https")
  expect(() => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "nope" })).toThrow("isn't a URL")
  const m = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://zorel.example/some/path", ZOREL_LISTEN: "0.0.0.0:8080", ZOREL_TRUSTED_PROXIES: "127.0.0.1, 10.0.0.2" })!
  expect(m).toEqual({ host: "0.0.0.0", port: 8080, publicUrl: new URL("https://zorel.example"), trustedProxies: ["127.0.0.1", "10.0.0.2"], folderRoots: [homedir()] })
  expect(serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "http://localhost:4317" })!.host).toBe("127.0.0.1") // default: this machine only
  expect(serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://a.ts.net", ZOREL_LISTEN: "[::]:4317" })!.host).toBe("::")
  expect(() => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://a.ts.net", ZOREL_LISTEN: "0.0.0.0:99999" })).toThrow("no valid port")
})

test("server mode: a public name for /mcp alone is https and not the app's own", () => {
  const at = (url: string) => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://a.ts.net", ZOREL_MCP_URL: url })!.mcpUrl?.href
  expect([at(""), at("https://mcp.example.com/mcp")]).toEqual([undefined, "https://mcp.example.com/"])
  for (const bad of ["http://mcp.example.com", "https://a.ts.net/mcp", "https://A.ts.net.:8443", "https://localhost", "mcp.example.com"]) expect(() => at(bad)).toThrow("ZOREL_MCP_URL")
})

test("server mode: with a public name for /mcp, the rest answers only at the server's own names", () => {
  const env = { ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://a.ts.net", ZOREL_ALLOWED_ORIGINS: "https://web.example.com:8443" }
  const mode = serverModeFrom({ ...env, ZOREL_MCP_URL: "https://mcp.example.com" })!
  for (const host of ["a.ts.net", "A.TS.NET.:443", "web.example.com", "localhost:4317", "127.0.0.1:4317", "[::1]:4317"]) expect([host, answersAll(mode, host)]).toEqual([host, true])
  for (const host of ["mcp.example.com", "MCP.example.com.", "mcp.example.com.:443", "other.example.com", "192.168.1.10:4317", "a.ts.net..", "", undefined]) expect([host, answersAll(mode, host)]).toEqual([host, false])
  expect(answersAll(serverModeFrom(env)!, "192.168.1.10:4317")).toBe(true) // without it, as before
})

test("server mode: projects' folders are picked inside ZOREL_FOLDER_ROOTS, the home folder by default, never the whole disk", () => {
  const at = (roots: string) => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://a.ts.net", ZOREL_FOLDER_ROOTS: roots })!.folderRoots
  expect(at(["/srv/projetos", " /home/time/repos/ "].join(delimiter))).toEqual(["/srv/projetos", "/home/time/repos"])
  expect(at("")).toEqual([homedir()])
  expect(() => at("projetos")).toThrow("absolute")
  expect(() => at("/")).toThrow("whole disk")
  expect(() => at("/srv/../")).toThrow("whole disk")
})

test("file vault: values sealed on disk, readable again with the key, the key file only the user's", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-vault-"))
  const vault = fileVault(dir)
  Effect.runSync(vault.set("AUTH_SECRET", "s3cret-value"))
  expect(readFileSync(join(dir, "vault.json"), "utf8")).not.toContain("s3cret-value")
  expect(fileVault(dir).get("AUTH_SECRET")).toBe("s3cret-value") // a restart reads it back
  if (process.platform !== "win32") expect(statSync(join(dir, "vault.key")).mode & 0o777).toBe(0o600)
  Effect.runSync(vault.set("AUTH_SECRET", ""))
  expect(fileVault(dir).get("AUTH_SECRET")).toBeUndefined()
})

test("admin routes: members refused, admins through", async () => {
  const { adminCheck } = await import("@zorel/contracts/capabilities")
  expect(adminCheck("GET", "/api/projects", { role: "member" })).toBeUndefined()
  expect(adminCheck("GET", "/api/audit", { role: "member" })).toBe("admins_only")
  expect(adminCheck("PUT", "/api/keys/OPENAI_API_KEY", { role: "admin" })).toBeUndefined()
  expect(adminCheck("POST", "/api/mcp/abc/options", { role: "member" })).toBeUndefined() // a routine step's options
  // Adding a connector is not an admins-only route: a member may add their own. Whose it is decides, in the handler
  // (connections.ts ownerFor: the team's is refused to a member), and server-mode.e2e.test.ts covers that.
  expect(adminCheck("POST", "/api/mcp", { role: "member" })).toBeUndefined()
})

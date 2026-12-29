import { expect, test } from "bun:test"
import { DEFAULT_PERMISSIONS } from "@zorel/contracts"
import { type AccessOutcome, accessChange, browserRoute, mcpRoute, privateHost, sitesNote, withAlways } from "./permissions"

const why = (o: AccessOutcome) => (o._tag === "refused" ? o.why : `not refused: ${o._tag}`)

const server = { id: "s1", mode: "approve" as const }
const p = (over = {}) => ({ ...DEFAULT_PERMISSIONS, grants: { s1: "write" as const }, ...over })

test("grants decide which tools an agent sees", () => {
  expect(mcpRoute(p({ grants: { s1: "none" } }), server, { name: "get", cls: "read" }, false).expose).toBe(false)
  expect(mcpRoute(p({ grants: { s1: "read" } }), server, { name: "get", cls: "read" }, false).expose).toBe(true)
  expect(mcpRoute(p({ grants: { s1: "read" } }), server, { name: "create", cls: "write" }, false).expose).toBe(false)
  // No grant (a new connector): no access until granted, whatever the server's mode.
  expect(mcpRoute(p(), { id: "s2", mode: "auto" }, { name: "get", cls: "read" }, false).expose).toBe(false)
  expect(mcpRoute(p(), { id: "s2", mode: "auto" }, { name: "create", cls: "write" }, false).expose).toBe(false)
})

test("destructive tools ask unless allowed for good or the server is trusted", () => {
  const del = { name: "delete_page", cls: "sensitive" as const }
  expect(mcpRoute(p({ grants: { s1: "write" } }), { id: "s1", mode: "auto" }, { name: "create", cls: "write" }, false).approve).toBe(false)
  expect(mcpRoute(p({ grants: { s1: "write" } }), { id: "s1", mode: "auto" }, del, false).approve).toBe(false)
  expect(mcpRoute(p({ grants: { s1: "write" } }), server, del, false).approve).toBe(true)
  expect(mcpRoute(p({ grants: { s1: "write" }, always: ["s1:delete_page"] }), server, del, false).approve).toBe(false)
  // "Ask first" asks for a destructive tool even on a trusted server.
  expect(mcpRoute(p({ grants: { s1: "write" } }), { id: "s1", mode: "auto" }, del, true).approve).toBe(true)
  expect(mcpRoute(p(), { id: "s1", mode: "read" }, { name: "create", cls: "write" }, true).approve).toBe(false) // not exposed at all
})

test("risky clicks always ask; the rest asks only when the agent asks first", () => {
  expect(browserRoute(p({ always: ["browser"] }), { element: "Place order" }, true, false)).toEqual({ approve: true, alwaysKey: null })
  expect(browserRoute(p(), { element: "Next page" }, true, false).approve).toBe(false)
  expect(browserRoute(p(), { element: "Next page" }, true, true).approve).toBe(true)
  // The agent's own label can't hide what the page calls the button.
  expect(browserRoute(p({ always: ["browser"] }), { element: "button" }, true, false, "Place order")).toEqual({ approve: true, alwaysKey: null })
  expect(browserRoute(p(), {}, true, false, "")).toEqual({ approve: false, alwaysKey: null })
  expect(browserRoute(p({ always: ["browser"] }), {}, true, true).approve).toBe(false)
  expect(withAlways(withAlways(p(), "browser"), "browser").always).toEqual(["browser"])
})

test("an access request names what changes, or why it can't", () => {
  const servers = [{ id: "s1", name: "GitHub", mode: "approve" as const }]
  const agent = (over = {}, access: "workspace" | "ask" | "full" = "workspace") => ({ access, permissions: p(over) })
  expect(accessChange(agent({ web: false }), { what: "web" }, servers)).toEqual({ _tag: "change", label: "use the web", phrase: { key: "approval.titles.accessWeb" }, next: p({ web: true }), access: "workspace" })
  expect(why(accessChange(agent(), { what: "web" }, servers))).toBe("You already have web access.")
  expect(accessChange(agent({ grants: { s1: "none" } }), { what: "github", level: "read" }, servers)).toEqual({ _tag: "change", label: "read GitHub", phrase: { key: "approval.titles.accessRead", params: { connector: "GitHub" } }, next: p({ grants: { s1: "read" } }), access: "workspace" })
  expect(accessChange(agent(), { what: "linear", level: "read" }, servers)).toEqual({ _tag: "missing", service: "linear" })
})

test("full access: the agent's level goes up to full, and says so when it already has it", () => {
  expect(accessChange({ access: "workspace", permissions: p() }, { what: "full" }, [])).toMatchObject({ access: "full", next: p() })
  expect(accessChange({ access: "ask", permissions: p() }, { what: "full" }, [])).toMatchObject({ access: "full" })
  expect(why(accessChange({ access: "full", permissions: p() }, { what: "full" }, []))).toBe("You already have full access.")
})

test("hosts: sites are added to the agent's list, normalized, without repeats, and the list is capped", () => {
  const change = accessChange({ access: "workspace", permissions: p() }, { what: "hosts", hosts: ["Registry.npmjs.org", "*.cloudflare.com:443", "registry.npmjs.org"] }, [])
  expect(change).toEqual({ _tag: "change", label: "reach registry.npmjs.org, *.cloudflare.com:443", phrase: { key: "approval.titles.accessHosts", params: { sites: "registry.npmjs.org, *.cloudflare.com:443" } }, next: p({ hosts: ["registry.npmjs.org", "*.cloudflare.com:443"] }), access: "workspace", sites: ["registry.npmjs.org", "*.cloudflare.com:443"] })
  // Already on the list: nothing new to grant. Added to what's there: the old ones stay.
  expect(why(accessChange({ access: "workspace", permissions: p({ hosts: ["api.x.com"] }) }, { what: "hosts", hosts: ["api.x.com"] }, []))).toBe("You can already reach those sites.")
  expect(accessChange({ access: "workspace", permissions: p({ hosts: ["api.x.com"] }) }, { what: "hosts", hosts: ["b.y.com"] }, [])).toMatchObject({ next: p({ hosts: ["api.x.com", "b.y.com"] }) })
  // What isn't a site, nothing given, too many asked at once, or a list already full.
  expect(why(accessChange({ access: "workspace", permissions: p() }, { what: "hosts", hosts: ["https://x.com/a"] }, []))).toContain('Not a site: https://x.com/a')
  expect(why(accessChange({ access: "workspace", permissions: p() }, { what: "hosts" }, []))).toContain("Name the sites")
  expect(why(accessChange({ access: "workspace", permissions: p() }, { what: "hosts", hosts: ["a.com", 7] }, []))).toContain("Not a site: 7")
  expect(why(accessChange({ access: "workspace", permissions: p() }, { what: "hosts", hosts: Array.from({ length: 51 }, (_, i) => `h${i}.example.com`) }, []))).toContain("50 at most")
  const full = Array.from({ length: 50 }, (_, i) => `h${i}.example.com`)
  expect(why(accessChange({ access: "workspace", permissions: p({ hosts: full }) }, { what: "hosts", hosts: ["new.example.com"] }, []))).toContain("holds 50 sites at most")
})

test("sites change nothing where there is no sandbox: full access, another engine, a computer without one", () => {
  expect(sitesNote("full", "claude-cli", true)).toContain("no sandbox")
  expect(sitesNote("workspace", "codex-cli", true)).toContain("Only Claude Code")
  expect(sitesNote("workspace", "claude-cli", false)).toContain("no command sandbox")
  expect(sitesNote("workspace", "claude-cli", true)).toBeUndefined()
  expect(sitesNote("ask", "claude-cli", true)).toBeUndefined()
})

test("a local-network page asks before an agent opens it; its own servers and the web don't", () => {
  for (const u of ["http://192.168.0.1", "10.0.0.5:8080", "http://169.254.169.254/latest/meta-data", "http://nas.local", "http://printer.lan", "http://box.internal", "https://nas.home.arpa", "http://router", "http://[fe80::1]"]) expect(privateHost(u)).toBe(true)
  for (const u of ["http://localhost:5173", "http://127.0.0.1:3000", "https://example.com", "example.com/path", undefined, ""]) expect(privateHost(u)).toBe(false)
  expect(browserRoute(p(), { url: "http://192.168.0.1" }, true, false)).toEqual({ approve: true, alwaysKey: null })
  expect(browserRoute(p(), { ref: "e3" }, true, false).approve).toBe(false)
})

test("a connector that isn't here comes back as missing, for the Connect card", () => {
  expect(accessChange({ access: "workspace", permissions: p() }, { what: " Notion " }, [])).toEqual({ _tag: "missing", service: "Notion" })
})

test("a service with several accounts: its name asks which one, an account's own name is enough", () => {
  const accounts = [{ id: "w", name: "GitHub · Work", mode: "approve" as const }, { id: "h", name: "GitHub · Home", mode: "approve" as const }]
  expect(accessChange({ access: "workspace", permissions: p() }, { what: "GitHub" }, accounts)).toEqual({ _tag: "refused", why: "GitHub has more than one account. Ask for one by its name: GitHub · Work, GitHub · Home." })
  expect(accessChange({ access: "workspace", permissions: p() }, { what: "github · home" }, accounts)).toMatchObject({ _tag: "change", label: "read GitHub · Home", next: { grants: { h: "read" } } })
  expect(accessChange({ access: "workspace", permissions: p() }, { what: "GitHub" }, accounts.slice(0, 1))).toMatchObject({ _tag: "change", next: { grants: { w: "read" } } }) // only one: no question
})

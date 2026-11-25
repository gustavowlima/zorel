import { expect, test } from "bun:test"
import { resolveSettings } from "@anthropic-ai/claude-agent-sdk"
import { sandboxHook, sandboxNotice, SANDBOX_FLAG, sandboxPolicy, settingsLayers } from "./claude-sdk.ts"
import { sandboxBlock, sandboxNoticeText } from "./policy.ts"

// Real outputs. The network line is the Bash sandbox's own message in Zorel's environment (a curl to a host off the
// allow list); the rest are the shapes Seatbelt, bubblewrap and Launch Services give.
test("a refused network call is read from the proxy's line, with its hosts and no port", () => {
  expect(sandboxBlock("deny network-outbound api.anthropic.com:443 (host is not on the allow list)")).toEqual({ kind: "network", hosts: ["api.anthropic.com"] })
  expect(sandboxBlock("deny network-outbound api.a.com:443 (host is not on the allow list)\ndeny network-outbound b.io:443 (host is not on the allow list)")).toEqual({ kind: "network", hosts: ["api.a.com", "b.io"] })
  expect(sandboxBlock("deny network-outbound 10.0.0.5:8080 (host is not on the allow list)")).toEqual({ kind: "network", hosts: ["10.0.0.5"] })
  // Output around the refusal that doesn't name a host still counts; the host is only taken from the refusal's own line.
  expect(sandboxBlock("fetch failed\nregistry.npmjs.org: host is not on the allow list\nsee package.json")).toEqual({ kind: "network", hosts: ["registry.npmjs.org"] })
})

test("a file or an app the sandbox stopped: Seatbelt, bubblewrap and Launch Services", () => {
  expect(sandboxBlock("cat: /Users/me/secret: Operation not permitted")).toEqual({ kind: "files", hosts: [] })
  expect(sandboxBlock("bash: /usr/local/x: Read-only file system")).toEqual({ kind: "files", hosts: [] })
  expect(sandboxBlock("LSOpenURLsWithRole() failed with error -10822.")).toEqual({ kind: "apps", hosts: [] })
  expect(sandboxBlock("open: kLSServerCommunicationErr")).toEqual({ kind: "apps", hosts: [] })
})

test("ordinary output and similar numbers are not the sandbox", () => {
  expect(sandboxBlock("ok")).toBeNull()
  expect(sandboxBlock("ls: nope: No such file or directory")).toBeNull()
  expect(sandboxBlock("exit code -108220")).toBeNull()
  expect(sandboxBlock("")).toBeNull()
})

test("the note names the sites, says the cause is the access level, and offers the two requests", () => {
  const note = sandboxNoticeText({ kind: "network", hosts: ["registry.npmjs.org"] })
  for (const part of ["registry.npmjs.org", "access level", "zorel_request_access", '"hosts"', '"full"']) expect(note).toContain(part)
  expect(sandboxNoticeText({ kind: "files", hosts: [] })).toContain('"full"')
})

test("a Bash result is read from its stdout and stderr; anything else as text or JSON", () => {
  expect(sandboxNotice({ stdout: "", stderr: "deny network-outbound api.a.com:443 (host is not on the allow list)" })).toContain("api.a.com")
  expect(sandboxNotice({ stdout: "hello" })).toBeUndefined()
  expect(sandboxNotice("Operation not permitted")).toContain("outside the folder")
  expect(sandboxNotice(undefined)).toBeUndefined()
})

test("sites go in the policy tier, per session; the flag layer keeps only Zorel's own choices", () => {
  const l = settingsLayers(true, ["registry.npmjs.org", "*.cloudflare.com"])
  expect(l.managedSettings.sandbox).toEqual(sandboxPolicy(["registry.npmjs.org", "*.cloudflare.com"]))
  expect(l.managedSettings.sandbox?.network).toEqual({ strictAllowlist: true, allowedDomains: ["registry.npmjs.org", "*.cloudflare.com"] })
  expect(l.sandbox).toEqual(SANDBOX_FLAG)
  // The sandbox allows hosts, not ports: a site's port is not passed on, and a host listed twice is listed once.
  expect(settingsLayers(true, ["api.x.com:443", "api.x.com", "*.y.org:8080"]).managedSettings.sandbox?.network.allowedDomains).toEqual(["api.x.com", "*.y.org"])
  // No sites: the policy tier keeps its empty list, as before.
  expect(settingsLayers(true).managedSettings.sandbox?.network.allowedDomains).toEqual([])
  // Without a sandbox there is no sandbox block, whatever the sites.
  expect(JSON.stringify(settingsLayers(false, ["x.com"]))).not.toContain("allowedDomains")
})

test("the SDK's own resolver keeps the granted sites in the effective sandbox", async () => {
  const hosts = ["registry.npmjs.org", "api.cloudflare.com"]
  const r = await resolveSettings({ settingSources: [], managedSettings: settingsLayers(true, hosts).managedSettings } as never)
  expect(r.effective.sandbox?.network).toMatchObject({ allowedDomains: hosts, strictAllowlist: true })
})

// A command that exits with an error comes as PostToolUseFailure: its text is `error`. The note reaches the model from
// either event, and only when the sandbox stopped it.
test("the sandbox note reaches the model after a failed command (PostToolUseFailure) as well as a finished one", async () => {
  const base = { session_id: "s", transcript_path: "", cwd: "/tmp", tool_name: "Bash", tool_input: {}, tool_use_id: "t" } as const
  const failed = await sandboxHook({ ...base, hook_event_name: "PostToolUseFailure", error: "deny network-outbound api.a.com:443 (host is not on the allow list)" } as never)
  expect(JSON.stringify(failed)).toContain("api.a.com")
  expect(JSON.stringify(failed)).toContain('"PostToolUseFailure"')
  const done = await sandboxHook({ ...base, hook_event_name: "PostToolUse", tool_response: { stdout: "", stderr: "Operation not permitted" } } as never)
  expect(JSON.stringify(done)).toContain("outside the folder")
  expect(await sandboxHook({ ...base, hook_event_name: "PostToolUseFailure", error: "exit 1: no such file" } as never)).toEqual({})
})

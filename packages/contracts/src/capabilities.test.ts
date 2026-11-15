import { describe, expect, test } from "bun:test"
import { capabilityOf, isSelfSigned, ruleOf, SIGNED_CAPABILITIES, signedRequestText } from "./capabilities.ts"
import { Api } from "./index.ts"

type Endpoint = { readonly method: string; readonly path: string }
const endpoints = (Object.values(Api.groups) as ReadonlyArray<{ endpoints: Record<string, Endpoint> }>).flatMap((g) => Object.values(g.endpoints))
// The server's routes outside the contract's HttpApi that change something (team, devices, uploads, the import).
const RAW = [
  ["PATCH", "/api/team"],
  ["POST", "/api/team/invitations"],
  ["DELETE", "/api/team/invitations/:id"],
  ["PATCH", "/api/team/members/:userId"],
  ["DELETE", "/api/team/members/:userId"],
  ["POST", "/api/team/members/:userId/code"],
  ["PUT", "/api/team/projects/:id/members"],
  ["DELETE", "/api/devices/:id"],
  ["POST", "/api/devices/:id/approve"],
  ["POST", "/api/devices/:id/pair"],
  ["POST", "/api/chats/:id/attachments"],
  ["POST", "/api/workspace/import"],
  ["DELETE", "/api/workspace/import"]
] as const
// Open routes: no session, so no device to classify (the claim and the sign-in check a code or a signature; hooks a token).
const OPEN = new Set(["/api/devices/claim", "/api/devices/:id/session", "/api/hooks/:token"])

describe("capabilities", () => {
  test("every route that changes something is classified on purpose, none by the fallback", () => {
    const unsafe = [...endpoints.filter((e) => e.method !== "GET").map((e) => [e.method, e.path] as const), ...RAW].filter(([, path]) => !OPEN.has(path))
    const missing = unsafe.filter(([method, path]) => !ruleOf(method, path.replace(/:[A-Za-z]+/g, "x")))
    expect(missing).toEqual([])
    expect(unsafe.length).toBeGreaterThan(100)
  })

  test("reading and working are free; deciding and changing for everyone are signed", () => {
    expect(capabilityOf("GET", "/api/chats")).toBe("read")
    expect(capabilityOf("POST", "/api/chats", { body: { projectId: "p1", agentIds: ["a1"], model: "m" } })).toBe("work")
    expect(capabilityOf("PATCH", "/api/memories/m1", { body: { state: "forgotten" } })).toBe("work")
    expect(capabilityOf("POST", "/api/routines/r1/run")).toBe("work") // running an existing routine
    for (const [method, path] of [["POST", "/api/routines"], ["PATCH", "/api/routines/r1"], ["PUT", "/api/routines/r1/flow"], ["POST", "/api/routines/r1/delivery/test"], ["POST", "/api/routines/r1/flow/test-step"]] as const)
      expect(capabilityOf(method, path)).toBe("decide") // what runs later unwatched, or a step or a delivery now
    expect(capabilityOf("POST", "/api/approvals/a1")).toBe("decide")
    expect(capabilityOf("GET", "/api/terminals", { upgrade: true })).toBe("decide")
    expect(capabilityOf("GET", "/api/terminals")).toBe("read")
    expect(capabilityOf("GET", "/api/folders")).toBe("read") // the team computer's folders, for a new project
    expect(capabilityOf("PATCH", "/api/agents/a1")).toBe("global")
    expect(capabilityOf("DELETE", "/api/chats/c1")).toBe("global")
    expect(capabilityOf("POST", "/api/some/new/route")).toBe("global") // unclassified: signed until someone decides
    expect([...SIGNED_CAPABILITIES].sort()).toEqual(["decide", "global"])
  })

  test("a change whose reach depends on what it sets: an agent's access, a project's folder; one's own device", () => {
    expect(capabilityOf("PATCH", "/api/chats/c1", { body: { title: "Lançamento" } })).toBe("work")
    expect(capabilityOf("PATCH", "/api/chats/c1", { body: { access: "full" } })).toBe("global")
    // Creating a chat with its own access, account or backups overrides its agents', as changing it does.
    for (const extra of [{ access: "full" }, { accountId: "acc1" }, { accountId: null }, { failover: [] }])
      expect(capabilityOf("POST", "/api/chats", { body: { projectId: "p1", agentIds: ["a1"], model: "m", ...extra } })).toBe("global")
    expect(capabilityOf("POST", "/api/projects", { body: { name: "Loja", brief: "" } })).toBe("work")
    expect(capabilityOf("POST", "/api/projects", { body: { name: "Loja", brief: "", path: "/srv/loja" } })).toBe("global")
    expect(capabilityOf("POST", "/api/projects", { body: { name: "Loja", brief: "", repository: "https://example.com/loja.git" } })).toBe("global")
    expect(capabilityOf("PATCH", "/api/projects/p1", { body: { repository: "https://example.com/loja.git" } })).toBe("global")
    // A new memory: in one's own scope, work; for a project, an agent or chosen agents, global.
    expect(capabilityOf("POST", "/api/memories", { body: { scope: "user", kind: "fact", title: "", text: "Chá verde" } })).toBe("work")
    expect(capabilityOf("POST", "/api/memories", { body: { scope: "project:p1", kind: "fact", title: "", text: "Deploy às sextas" } })).toBe("global")
    expect(capabilityOf("POST", "/api/memories", { body: { scope: "agent:a1", kind: "fact", title: "", text: "Tom formal" } })).toBe("global")
    expect(capabilityOf("POST", "/api/memories", { body: { scope: "user", kind: "fact", title: "", text: "x", agents: ["a1"] } })).toBe("global")
    expect(capabilityOf("POST", "/api/memories", { body: undefined })).toBe("global") // unreadable: signed
    expect(capabilityOf("PATCH", "/api/projects/p1", { body: { sharedBrowser: true } })).toBe("global")
    for (const state of ["active", "forgotten"]) expect(capabilityOf("PATCH", "/api/memories/m1", { body: { state } })).toBe("work") // keep, discard, undo, forget
    expect(capabilityOf("PATCH", "/api/memories/m1", { body: { text: "Prefere respostas curtas" } })).toBe("work")
    expect(capabilityOf("PATCH", "/api/memories/m1", { body: { scope: "project:p1" } })).toBe("global") // into a project everyone reads
    expect(capabilityOf("PATCH", "/api/memories/m1", { body: { agents: ["a1"] } })).toBe("global")
    expect(capabilityOf("DELETE", "/api/memories/m1")).toBe("global") // deleted for good
    expect(capabilityOf("DELETE", "/api/devices/d1", { deviceId: "d1" })).toBe("work") // "Disconnect this phone"
    expect(capabilityOf("DELETE", "/api/devices/d2", { deviceId: "d1" })).toBe("global")
  })

  test("the approval and pair routes check their own signature; the canonical text has one field per line", () => {
    expect(isSelfSigned("POST", "/api/devices/d1/approve")).toBe(true)
    expect(isSelfSigned("POST", "/api/approvals/a1")).toBe(false)
    const text = signedRequestText({ deviceId: "d1", method: "patch", path: "/api/agents/a1?x=1", bodySha256: "h", signedAt: 5, nonce: "n" })
    expect(text).toBe("zorel-request\nd1\nPATCH\n/api/agents/a1?x=1\nh\n5\nn")
  })
})

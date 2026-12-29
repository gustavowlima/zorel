import { describe, expect, test } from "bun:test"
import { adminCheck, canonicalPath, capabilityOf, decodeSegment, isSelfSigned, phoneCheck, ruleOf, SIGNED_CAPABILITIES, signedRequestText } from "./capabilities"
import { Api } from "./index"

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
    // Creating a chat with its own access or account overrides its agents', as changing it does.
    for (const extra of [{ access: "full" }, { accountId: "acc1" }, { accountId: null }])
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

  test("a phone reads artifacts and every artifact write is refused for it", () => {
    const writes: Array<[string, string]> = [
      ["POST", "/api/artifacts"], ["POST", "/api/artifacts/upload"], ["POST", "/api/artifacts/a1/trash"], ["POST", "/api/artifacts/a1/untrash"],
      ["DELETE", "/api/artifacts/a1"], ["POST", "/api/artifacts/a1/versions/2/restore"], ["PUT", "/api/artifacts/a1/versions/2/name"],
      ["POST", "/api/artifacts/a1/versions/2/copy"], ["PUT", "/api/artifacts/a1/share"], ["POST", "/api/artifacts/a1/as-sheet"],
      ["PUT", "/api/artifacts/a1/chats/c1"], ["POST", "/api/artifacts/a1/links"], ["DELETE", "/api/artifact-links/l1"],
      ["PUT", "/api/artifact-storage/s3"], ["POST", "/api/artifact-storage/activate"], ["PUT", "/api/artifact-storage/public-links"]
    ]
    for (const [method, path] of writes) expect(phoneCheck(method, path)).toBe("read_only_on_phone")
    for (const path of ["/api/artifacts", "/api/artifacts/a1/bytes", "/api/artifacts/a1/versions"]) expect(phoneCheck("GET", path)).toBeUndefined()
    for (const method of ["GET", "POST", "PUT"]) expect(phoneCheck(method, "/api/live/a1")).toBe("read_only_on_phone") // the socket can write
    expect(phoneCheck("POST", "/api/artifactsx")).toBeUndefined()
    expect(phoneCheck("POST", "/api/chats")).toBeUndefined()
  })
})

// Security audit 2026-12-07 (findings 1-2): one canonical path for every access decision.
test("canonicalPath reads a target the way the router does", () => {
  for (const t of ["/api/chats", "//api/chats", "/api//chats", "/%61pi/chats", "/api/chats/", "/api/chats;x=1", "/api/chats?a=1", "/api/chats#f", "http://h/api/chats"])
    expect([t, canonicalPath(t)]).toEqual([t, "/api/chats"])
  expect(canonicalPath("/API/Chats")).toBe("/API/Chats") // case kept (ids); lists match any case
  expect(canonicalPath("/api/chats/%41bc")).toBe("/api/chats/Abc")
  expect(decodeSegment(canonicalPath("/api/chats/a%2Fb")!.split("/")[3]!)).toBe("a/b") // a reserved escape adds no segment
  expect(canonicalPath("/api/chats/a%2Fb")!.split("/")).toHaveLength(4)
  expect(canonicalPath("/")).toBe("/")
})
test("canonicalPath refuses what it can't read the same way", () => {
  for (const t of ["api/chats", "/api/%zz", "/api/%00", "/api/../server", "/api/%2e%2e/server", "/api/./x", ""]) expect([t, canonicalPath(t)]).toEqual([t, undefined])
})
test("lists match any case and the terminals are admins'", () => {
  expect(adminCheck("GET", "/API/Workspace/Export", { role: "member" })).toBe("admins_only")
  expect(adminCheck("GET", "/api/terminals", { role: "member" })).toBe("admins_only")
  // The whole database: the owner's alone, to take or to replace (an admin doesn't read others' private chats).
  for (const [method, path] of [["GET", "/API/Workspace/Export"], ["GET", "/api/workspace/import"], ["POST", "/api/workspace/import"], ["DELETE", "/api/workspace/import"]] as const)
    expect([method, path, ...["member", "admin", "owner"].map((role) => adminCheck(method, path, { role }))]).toEqual([method, path, "admins_only", "owners_only", undefined])
  expect(adminCheck("GET", "/api/terminals", { role: "admin" })).toBeUndefined()
  expect(adminCheck("POST", "/API/Chats/c1/Preview", { role: "member" })).toBe("admins_only") // it runs a command
  expect(adminCheck("POST", "/api/chats/c1/preview", { role: "owner" })).toBeUndefined()
  expect(adminCheck("GET", "/api/version", { role: "member" })).toBe("admins_only")
  expect(adminCheck("POST", "/api/version/update", { role: "member" })).toBe("admins_only")
  expect(ruleOf("GET", "/API/TERMINALS")).toBeDefined()
})

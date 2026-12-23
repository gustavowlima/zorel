import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index"

const project = { id: "p1", name: "Atlas", brief: "", path: null, agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0 }
const server = { id: "docs", projectId: "p1", name: "docs", command: "npx", args: ["-y", "docs"], url: "", envKeys: [], mode: "approve", auth: "none", enabled: true, ownerId: null, createdAt: 0 }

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

test("saving a project sends only what changed, and a refused folder reaches the page with its reason", async () => {
  const { engine, sent } = make(() => project)
  await engine.projects.update("p1", { path: null })
  expect(sent[0]).toEqual({ method: "PATCH", path: "/api/projects/p1", body: { path: null } })
  const refused = createEngine({
    request: async () => {
      throw new Error(JSON.stringify({ _tag: "WorkspaceInvalid", reason: "missing", message: "No such folder" }))
    },
    rpc: async () => [],
    stream: () => () => {}
  })
  const error = await refused.projects.update("p1", { path: "/nowhere" }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toMatchObject({ reason: "missing" })
})

test("a connector test says its tools or why it did not connect", async () => {
  const { engine, sent } = make((_m, path) => (path.endsWith("/tools") ? { tools: [{ name: "search", description: "Finds", cls: "read" }], error: null } : server))
  const tested = await engine.projects.testConnector("docs")
  expect(sent[0]?.path).toBe("/api/mcp/docs/tools")
  expect(tested.tools[0]).toMatchObject({ name: "search", cls: "read" })
  const failed = make(() => ({ tools: [], error: "spawn npx ENOENT" }))
  expect((await failed.engine.projects.testConnector("docs")).error).toBe("spawn npx ENOENT")
})

test("a connector is switched, moved to another mode and removed by its id", async () => {
  const { engine, sent } = make(() => server)
  await engine.projects.patchConnector("docs", { enabled: false })
  await engine.projects.patchConnector("docs", { mode: "read" })
  await engine.projects.removeConnector("docs")
  expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(["PATCH /api/mcp/docs", "PATCH /api/mcp/docs", "DELETE /api/mcp/docs"])
  expect(sent[1]?.body).toEqual({ mode: "read" })
})

test("a team's members and its project's members decode (team servers only)", async () => {
  const { engine } = make((_m, path) => (path === "/api/team" ? { me: { role: "admin" }, members: [{ userId: "u1", name: "Ana", role: "member" }] } : { members: ["u1"] }))
  expect((await engine.projects.team()).me.role).toBe("admin")
  expect((await engine.projects.projectMembers("p1")).members).toEqual(["u1"])
})

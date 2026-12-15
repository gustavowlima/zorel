import { expect, test } from "bun:test"
import { createEngine, type Transport } from "../index.ts"
import { artifactBytesPath, artifactThumbPath, artifactUploadPath, groupByDate } from "./artifacts.ts"

const meta = { id: "a1", kind: "document", title: "Plano", excerpt: "", ownerType: "person", ownerId: "ana", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: 0, updatedAt: 0 }
const make = (answer: (method: string, path: string, body?: unknown) => unknown) => {
  const sent: Array<{ method: string; path: string; body?: unknown }> = []
  const transport: Transport = { request: async (method, path, body) => (sent.push({ method, path, body }), answer(method, path, body)), rpc: async () => [], stream: () => () => {} }
  return { sent, engine: createEngine(transport) }
}

test("list sends only the filters set, trash as 1/0; the answer is decoded with the contract", async () => {
  const { engine, sent } = make(() => [meta])
  expect((await engine.artifacts.list({ q: "plano", kind: "document", trashed: true, limit: 20 }))[0]?.title).toBe("Plano")
  expect(sent[0]?.path).toBe("/api/artifacts?q=plano&kind=document&trashed=1&limit=20")
  await engine.artifacts.list()
  expect(sent[1]?.path).toBe("/api/artifacts")
})

test("version, share and trash calls use the contract's routes", async () => {
  const { engine, sent } = make((m, p) => (p.endsWith("/share") ? { workspace: "none", agents: "none", rows: [] } : p.includes("/versions/") && m === "PUT" ? { n: 2, name: "Final", contentType: "text/plain", size: 1, sha256: "x", authorType: "person", authorId: "ana", runId: null, createdAt: 0 } : meta))
  await engine.artifacts.trash("a1")
  await engine.artifacts.restore("a1")
  await engine.artifacts.rename("a1", "Novo")
  await engine.artifacts.restoreVersion("a1", 2)
  expect((await engine.artifacts.nameVersion("a1", 2, "Final")).name).toBe("Final")
  await engine.artifacts.setShare("a1", { workspace: "view", agents: "none", rows: [] })
  expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(["POST /api/artifacts/a1/trash", "POST /api/artifacts/a1/untrash", "PUT /api/artifacts/a1/title", "POST /api/artifacts/a1/versions/2/restore", "PUT /api/artifacts/a1/versions/2/name", "PUT /api/artifacts/a1/share"])
})

test("byte paths", () => {
  expect(artifactBytesPath("a 1")).toBe("/api/artifacts/a%201/bytes")
  expect(artifactBytesPath("a1", 3)).toBe("/api/artifacts/a1/bytes?v=3")
  expect(artifactThumbPath("a1", 96)).toBe("/api/artifacts/a1/thumb?w=96")
  expect(artifactUploadPath({ chat: "c1", title: "Orçamento" })).toBe("/api/artifacts/upload?chat=c1&title=Or%C3%A7amento")
  expect(artifactUploadPath()).toBe("/api/artifacts/upload")
})

test("date groups: today, last 7 days, last 30 days, older; empty ones left out; order kept", () => {
  const now = new Date(2026, 11, 15, 15, 0).getTime()
  const day = 86_400_000
  const at = (daysAgo: number) => ({ updatedAt: now - daysAgo * day - (daysAgo === 0 ? 3_600_000 : 0), n: daysAgo })
  const groups = groupByDate([at(0), at(2), at(3), at(20), at(90)], now)
  expect(groups.map((g) => [g.key, g.items.map((i) => i.n)])).toEqual([["today", [0]], ["week", [2, 3]], ["month", [20]], ["older", [90]]])
  expect(groupByDate([at(90)], now).map((g) => g.key)).toEqual(["older"])
  expect(groupByDate([], now)).toEqual([])
})

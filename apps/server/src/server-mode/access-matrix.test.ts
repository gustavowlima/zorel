// SC-004 (spec 014): every route of the API is classified, so a new one can't slip in unchecked. Each is open (signed
// out: sign-in, setup, webhooks), for admins only (adminCheck), checked against what it names (visibility.ts: a chat,
// project, attachment, turn, approval, routine, memory, page or agent the person can't see answers 404), or shared by
// the team on purpose (lists filtered per person, the team's agents and connectors). A route in none of these fails.
import { expect, test } from "bun:test"
import { Api } from "@zorel/contracts"
import { HttpApi } from "effect/http-api"
import { openPath } from "./server-routes"
import { adminCheck } from "@zorel/contracts/capabilities"
import { namedIn } from "#server/access/visibility"

// Team-wide by design: lists the handlers filter per person (main.ts `seen`), creating one's own things, and the
// team's shared crew and connectors (members use them, admins change them).
const SHARED = [
  "GET /api/projects", "POST /api/projects", "GET /api/chats", "POST /api/chats", "GET /api/agents", "POST /api/agents", "POST /api/agents/draft", "POST /api/agents/improve-instructions",
  "GET /api/teams", "POST /api/teams", "PATCH /api/teams/:id", "DELETE /api/teams/:id", "GET /api/models", "GET /api/search",
  "GET /api/memories", "POST /api/memories", "GET /api/memories/map", "POST /api/memories/map/links", "POST /api/memories/map/links/remove",
  "GET /api/pages", "POST /api/pages", "GET /api/routines", "POST /api/routines", "POST /api/routines/test-trigger", "GET /api/routine-runs",
  "GET /api/routine-steps/uncertain", "GET /api/today", "POST /api/today/read", "POST /api/activity", "GET /api/accounts", "GET /api/mcp",
  "GET /api/mcp/signed-in", "GET /api/mcp/:id/catalog", "GET /api/mcp/:id/tools", "POST /api/mcp/:id/options", "GET /api/preferences",
  "GET /api/skills/files", "GET /api/channels/telegram", "GET /api/computer", "GET /api/computer/:id/state", "POST /api/computer/:id/open",
  "POST /api/computer/:id/start", "POST /api/computer/:id/restart", "PUT /api/projects/order", "PUT /api/chats/order", "GET /api/tasks", "POST /api/tasks",
  // Connectors: the handlers decide per connector (connections.ts): the team's is an admin's to change (AdminsOnly), a person's own is theirs alone (anyone else: not found).
  "POST /api/mcp", "PATCH /api/mcp/:id", "DELETE /api/mcp/:id", "POST /api/mcp/:id/sign-in", "PUT /api/mcp/:id/credentials",
  // Spec 030: a suggestion is checked against its owner in the handler (anyone else: not found).
  "GET /api/vault", "GET /api/vault/status", "POST /api/vault", "PATCH /api/vault/:id", "DELETE /api/vault/:id", "GET /api/vault/:id/uses", "POST /api/vault/:id/sign-out", // each checks its owner
  "GET /api/programs", "POST /api/programs", "DELETE /api/programs/:id", // spec 064: one's own tokens; the handler looks only at the caller's
  "GET /api/suggestions", "POST /api/suggestions/:id/start", "POST /api/suggestions/:id/hide",
  "GET /api/suggestions/setting", "PUT /api/suggestions/setting",
  "GET /api/diary", // spec 059: only the caller's own lines, of chats they see
  "GET /api/waits", // spec 063: only the commands of chats the caller sees
  // Spec 031: the agenda reads and writes only the caller's own calendar sign-in; routines are filtered per person.
  "GET /api/agenda", "POST /api/agenda/meetings", "PATCH /api/agenda/meetings/:id", "DELETE /api/agenda/meetings/:id", "POST /api/agenda/meetings/now", "POST /api/agenda/meetings/:id/conference", "GET /api/agenda/meetings/:id/conference",
  "GET /api/github/repositories", // read with the caller's own GitHub key only (github.ts)
  // Spec 032: the caller's own Google sign-in.
  "GET /api/agenda/google", "POST /api/agenda/google/connect", "DELETE /api/agenda/google",
  "GET /api/agenda/google/client", // the client id and the redirect URI only (never the secret); setting it is admins'
  // Spec 044: ArtifactService decides per artifact inside (canRead / writable; not allowed answers not found), never the route.
  "GET /api/artifacts", "POST /api/artifacts", "GET /api/artifacts/:id", "POST /api/artifacts/:id/trash", "POST /api/artifacts/:id/untrash", "PUT /api/artifacts/:id/title", "DELETE /api/artifacts/:id",
  "GET /api/artifacts/:id/versions", "GET /api/artifacts/:id/versions/:n", "POST /api/artifacts/:id/versions/:n/restore", "PUT /api/artifacts/:id/versions/:n/name",
  "POST /api/artifacts/:id/versions/:n/copy", "GET /api/artifacts/:id/share", "PUT /api/artifacts/:id/share", "GET /api/artifacts/:id/chats", "PUT /api/artifacts/:id/chats/:chatId",
  // Spec 049: a meeting is its person's alone, checked in the handler (anyone else: not found).
  "GET /api/settings/meetings", "GET /api/settings/meetings/openrouter-models", "POST /api/settings/meetings/models/:id", "DELETE /api/settings/meetings/models/:id", "GET /api/meetings", "POST /api/meetings", "GET /api/meetings/:id", "DELETE /api/meetings/:id", "PUT /api/meetings/:id/title", "PUT /api/meetings/:id/notes", "POST /api/meetings/:id/notes/revise", "POST /api/meetings/:id/notes/generate", "POST /api/meetings/:id/retry", "POST /api/meetings/:id/items/extract", "POST /api/meetings/:id/items/accept", "PUT /api/meetings/:id/items/status", "GET /api/meeting-items/pending", "DELETE /api/meetings/:id/record",
  "GET /api/dictation", "POST /api/dictation", // one's own voice into text, kept nowhere; downloading the model is an administrator's
  // Folders: the service decides who sees and manages each one (folders.ts); an unseen folder answers not-found.
  "PUT /api/artifacts/:id/folder", "GET /api/artifact-folders", "POST /api/artifact-folders", "PUT /api/artifact-folders/:id/name", "PUT /api/artifact-folders/:id/parent",
  "GET /api/artifact-folders/:id/share", "PUT /api/artifact-folders/:id/share", "DELETE /api/artifact-folders/:id"
]

const member = { role: "member", sessionAt: Date.now() }
const sample = (path: string) => path.replace(/:[a-zA-Z]+/g, "x1")
const classify = (method: string, path: string) => {
  const p = sample(path)
  if (openPath(p)) return "open"
  if (adminCheck(method, p, member) === "admins_only") return "admin"
  if (Object.keys(namedIn(p, new URLSearchParams())).length) return "checked"
  if (SHARED.includes(`${method} ${path}`)) return "shared"
  return "unclassified"
}

test("SC-004: every API route is open, admin-only, checked against what it names, or shared on purpose", () => {
  const routes: string[] = []
  HttpApi.reflect(Api, { onGroup: () => {}, onEndpoint: ({ endpoint }) => routes.push(`${endpoint.method} ${endpoint.path}`) })
  expect(routes.length).toBeGreaterThan(100)
  const unclassified = routes.filter((r) => {
    const [method, path] = r.split(" ") as [string, string]
    return classify(method, path) === "unclassified"
  })
  expect(unclassified).toEqual([])
})

test("the server machine and its money are admins' (processes, folders, desktop, usage, erasing a computer)", () => {
  for (const [method, path] of [["GET", "/api/processes"], ["DELETE", "/api/processes/servers/1"], ["GET", "/api/folders"], ["GET", "/api/desktop/apps"], ["GET", "/api/usage"], ["POST", "/api/computer/erase/a1"], ["POST", "/api/installer"]] as const)
    expect(adminCheck(method, path, member)).toBe("admins_only")
  expect(adminCheck("POST", "/api/installer", { role: "admin" })).toBeUndefined()
})

test("spec 032: only admins set or clear the team's Google client", () => {
  for (const m of ["PUT", "DELETE"]) expect(adminCheck(m, "/api/agenda/google/client", member)).toBe("admins_only")
  expect(adminCheck("PUT", "/api/agenda/google/client", { role: "admin" })).toBeUndefined()
  expect(adminCheck("POST", "/api/agenda/google/connect", member)).toBeUndefined()
})

test("ids of other kinds name what they belong to; words in those paths don't", () => {
  expect(namedIn("/api/turns/t1/undo", new URLSearchParams())).toEqual({ ref: { kind: "turns", id: "t1" } })
  expect(namedIn("/api/approvals/a1", new URLSearchParams())).toEqual({ ref: { kind: "approvals", id: "a1" } })
  expect(namedIn("/api/memories/map", new URLSearchParams())).toEqual({})
  expect(namedIn("/api/agents/draft", new URLSearchParams())).toEqual({})
})

test("only administrators can configure the meeting bot or provision its browser", () => {
  expect(adminCheck("GET", "/api/settings/meetings", member)).toBeUndefined()
  expect(adminCheck("PUT", "/api/settings/meetings", member)).toBe("admins_only")
  expect(adminCheck("POST", "/api/settings/meetings/browser", member)).toBe("admins_only")
  expect(adminCheck("PUT", "/api/settings/meetings", { role: "owner" })).toBeUndefined()
})

// Front gaps B: shared-channel people, the Builder's "Edit first", the memory chip's Move, the approval-gone line, the agents'
// own copies and your attachments. A real engine client over a fake transport, as chat-screen.test.tsx does.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { ASK_TOOL_NAME } from "@zorel/client"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { platform } from "../../platform"

const ctl = vi.hoisted(() => ({
  emit: (_event: unknown): void => {},
  rpcs: [] as Array<[string, unknown]>,
  requests: [] as Array<[string, string, unknown]>,
  answers: {} as Record<string, unknown>,
  failures: {} as Record<string, unknown>,
  rpcFail: undefined as unknown,
  invokes: [] as Array<[string, unknown]>
}))
vi.mock("../../platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../platform")>()),
  platform: {
    kind: "tauri",
    call: async (command: string, args: unknown) => {
      ctl.invokes.push([command, args])
      if (command !== "engine_download") return undefined
      return String((args as { path?: string }).path).startsWith("/api/browser/picture") ? new TextEncoder().encode(JSON.stringify({ picture: "AQID", url: "https://www.shop.example/x" })).buffer : new Uint8Array([1, 2, 3]).buffer
    },
    openChannel: () => ({ id: new Promise(() => {}), mute() {} }),
    supports: () => true
  }
}))
vi.mock("../../engine", async () => {
  const { createEngine } = await import("@zorel/client")
  return {
    engine: createEngine({
      request: async (method, path, body) => {
        ctl.requests.push([method, path, body])
        if (path in ctl.failures) throw new Error(JSON.stringify(ctl.failures[path]))
        if (path === "/api/team" && !(path in ctl.answers)) throw new Error("404")
        return ctl.answers[`${method} ${path}`] ?? ctl.answers[path] ?? []
      },
      rpc: async (tag, payload) => {
        ctl.rpcs.push([tag, payload])
        if (tag === "decide" && ctl.rpcFail) throw ctl.rpcFail
        return tag === "send" ? { turnId: "t-new" } : null
      },
      stream: (tag, _payload, onItem) => {
        if (tag === "subscribeChat") ctl.emit = onItem
        return () => {}
      }
    })
  }
})

import { ChatScreen } from "./chat-screen"
import { forgetPictures } from "./attachments"

const baseChat = { id: "c1", projectId: null, agentIds: ["a1"], title: "Checkout", parentId: null, accountId: null, effort: null, access: null, model: "claude-cli/sonnet", modelPinned: false, summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {}, resumeAt: null, preview: null, lastAt: 1, visibility: "private", people: [], createdAt: 0 }
const agent = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over })
const message = (id: string, over: Record<string, unknown> = {}) => ({ id, chatId: "c1", role: "user", text: "Hello there", agentId: null, model: null, error: null, steps: [], attachments: [], switches: [], turnId: null, changes: [], revertedAt: null, accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: null, roundOf: null, at: 1000, ...over })
const status = { chatId: "c1", state: "idle", agentId: null, label: "", unread: false, updatedAt: 1 }
const snapshot = (messages: unknown[] = [], over: Record<string, unknown> = {}) => ({ _tag: "snapshot", snapshot: { messages, turns: [], partial: [], steps: [], approvals: [], status, ...over } })
const team = { me: { id: "u2", role: "member" }, name: "Loja", members: [{ userId: "u1", role: "owner", since: 0, name: "Ana Souza" }, { userId: "u2", role: "member", since: 0, name: "Rui Alves" }], invitations: [] }
const proposal = { id: "ap1", chatId: "c1", turnId: "t1", stepId: null, agentId: "z1", kind: "tool", tool: "zorel_create_agent", summary: "", args: "{}", cwd: null, alwaysKey: null, createdAt: 1, expiresAt: 2, proposal: { kind: "create", agents: [{ name: "Rex", title: "Reviewer", description: "Reviews code", instructions: "Review it.", model: "claude-cli/sonnet", access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, scope: "global", reason: "fits" }] } }

beforeEach(() => {
  setLocale("en")
  ctl.rpcs = []
  ctl.requests = []
  ctl.failures = {}
  ctl.rpcFail = undefined
  ctl.invokes = []
  forgetPictures()
  ctl.answers = { "/api/chats": [baseChat], "/api/agents": [agent("a1", "Ana")], "/api/chats/c1/context": { model: "claude-cli/sonnet", windowTokens: 200000, usedTokens: 50000, parts: [], messagesSinceSummary: 1, compactAfter: 80, lastInputTokens: null } }
  URL.createObjectURL = () => "blob:picture"
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 800 })
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 800 })
  HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never
})
afterEach(cleanup)

const open = async () => {
  render(<MemoryRouter><ChatScreen chatId="c1" /></MemoryRouter>)
  await screen.findByRole("heading", { name: "Checkout" })
}
const push = (event: unknown) => act(async () => { ctl.emit(event); await new Promise((r) => setTimeout(r, 60)) })

// ---------- people in a shared channel ----------

test("in a shared channel another person's message has their byline and initials, and mine stays a bubble", async () => {
  ctl.answers["/api/chats"] = [{ ...baseChat, visibility: "shared", people: [{ personId: "u1", role: "owner" }, { personId: "u2", role: "member" }] }]
  ctl.answers["/api/team"] = team
  await open()
  await push(snapshot([message("m1", { text: "From Ana", authorPersonId: "u1" }), message("m2", { text: "From me", authorPersonId: "u2", at: 2000 })]))
  await screen.findByText("From Ana")
  expect(screen.getByText("Ana Souza")).toBeTruthy()
  expect(screen.getByText("AS")).toBeTruthy()
  // mine: a bubble with its copy button, no byline of my own
  expect(screen.queryByText("Rui Alves")).toBeNull()
  expect(screen.getByText("From me").closest("[data-bubble]")).toBeTruthy()
  expect(screen.getByText("From Ana").closest("[data-bubble]")).toBeNull()
})

test("on a local engine (no team) every message is a bubble and no person shows", async () => {
  await open()
  await push(snapshot([message("m1", { text: "Mine", authorPersonId: "u1" })]))
  await screen.findByText("Mine")
  expect(screen.getByText("Mine").closest("[data-bubble]")).toBeTruthy()
  expect(document.querySelector("[data-avatar]")).toBeNull()
})

// ---------- an agent's proposal of new agents (any agent, spec 042) ----------

const builderChat = () => {
  ctl.answers["/api/chats"] = [{ ...baseChat, agentIds: ["a1"] }]
  ctl.answers["/api/agents"] = [agent("a1", "Ada")]
}

test("Create sends no edits as one empty override per proposed agent", async () => {
  builderChat()
  await open()
  await push(snapshot([message("m1", { text: "Make a reviewer" })], { approvals: [proposal] }))
  fireEvent.click(await screen.findByRole("button", { name: "Create Rex" }))
  expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "ap1", outcome: "approved", overrides: [{}] }])
})

test("Edit opens the creation form filled with the proposal; what is changed shows on the card and goes with Create", async () => {
  builderChat()
  await open()
  await push(snapshot([message("m1", { text: "Make a reviewer" })], { approvals: [proposal] }))
  fireEvent.click(await screen.findByRole("button", { name: "Edit first" }))
  const sheet = await screen.findByTestId("proposal-editor")
  expect(within(sheet).getByDisplayValue("Reviews code")).toBeTruthy()
  fireEvent.change(within(sheet).getByDisplayValue("Rex"), { target: { value: "Rita" } })
  fireEvent.change(within(sheet).getByDisplayValue("Review it."), { target: { value: "Review every change." } })
  fireEvent.click(within(sheet).getByRole("radio", { name: /Never asks/ }))
  fireEvent.click(within(sheet).getByRole("button", { name: "Done" }))
  await waitFor(() => expect(screen.queryByTestId("proposal-editor")).toBeNull())
  expect(screen.getByText(/Never asks/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Create Rita" }))
  expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "ap1", outcome: "approved", overrides: [{ name: "Rita", instructions: "Review every change.", access: "full" }] }])
})

// ---------- memory chip, approval gone, copies ----------

test("a memory an agent kept here opens whole, and can move to another owner", async () => {
  ctl.answers["/api/memories"] = [{ id: "mem1", scope: "user", kind: "fact", title: "", text: "Likes tabs", state: "active", origin: "auto", chatId: "c1", agentId: "a1", createdAt: 500, confirmedAt: 500 }]
  ctl.answers["/api/agents"] = [agent("a1", "Ana"), agent("a2", "Rex")]
  await open()
  await push(snapshot([message("m1")]))
  fireEvent.click(await screen.findByRole("button", { name: "Saved to memory, about you: Likes tabs" }))
  const memory = within(await screen.findByRole("dialog", { name: "Memory" }))
  expect(memory.getByText("Likes tabs")).toBeTruthy()
  fireEvent.click(memory.getByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Move…" }))
  fireEvent.click(await screen.findByRole("option", { name: /Rex/ }))
  await waitFor(() => expect(ctl.requests.some(([m, p, b]) => m === "PATCH" && p === "/api/memories/mem1" && JSON.stringify(b) === JSON.stringify({ scope: "agent:a2" }))).toBe(true))
})

test("a decision that arrives after the request ended says it is gone", async () => {
  ctl.rpcFail = new Error(JSON.stringify({ _tag: "ApprovalNotFound", approvalId: "q1" }))
  await open()
  const question = { id: "q1", chatId: "c1", turnId: "t1", stepId: null, agentId: "a1", kind: "question", tool: ASK_TOOL_NAME, summary: "Which one?", args: JSON.stringify({ options: ["A", "B"] }), cwd: null, alwaysKey: null, createdAt: 1, expiresAt: 2 }
  await push(snapshot([message("m1")], { approvals: [question] }))
  const option = await screen.findByRole("radio", { name: "A" })
  fireEvent.click(option)
  fireEvent.click(within(option.closest<HTMLElement>("section[aria-label]")!).getByRole("button", { name: "Send" }))
  expect(await screen.findByText("That request was already decided or expired.")).toBeTruthy()
})

test("an agent's own copy shows once its turn ends; Merge joins it and Discard asks first", async () => {
  ctl.answers["/api/chats"] = [{ ...baseChat, projectId: "p1", agentWorktrees: { a1: { path: "/tmp/copy", branch: "zorel/ana-1" } } }]
  await open()
  await push(snapshot([message("m1")]))
  expect(await screen.findByText("Ana works in a copy of its own")).toBeTruthy()
  expect(screen.getByText("zorel/ana-1")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Merge into the project" }))
  await waitFor(() => expect(ctl.requests).toContainEqual(["POST", "/api/chats/c1/agents/a1/worktree/merge", {}]))
  fireEvent.click(screen.getByRole("button", { name: "Discard" }))
  expect(ctl.requests.some(([m, p]) => m === "DELETE" && p === "/api/chats/c1/agents/a1/worktree")).toBe(false)
  const confirm = await screen.findByRole("dialog")
  fireEvent.click(within(confirm).getByRole("button", { name: "Discard" }))
  await waitFor(() => expect(ctl.requests.some(([m, p]) => m === "DELETE" && p === "/api/chats/c1/agents/a1/worktree")).toBe(true))
})

test("a copy waits while its owner's turn runs, and a refusal's words stay on the row", async () => {
  ctl.answers["/api/chats"] = [{ ...baseChat, projectId: "p1", agentWorktrees: { a1: { path: "/tmp/copy", branch: "zorel/ana-1" } } }]
  ctl.failures["/api/chats/c1/agents/a1/worktree/merge"] = { message: "CONFLICT in a.txt" }
  await open()
  await push(snapshot([message("m1")], { status: { ...status, state: "running", agentId: "a1" } }))
  await screen.findByText("Hello there")
  expect(screen.queryByText("Ana works in a copy of its own")).toBeNull()
  await push({ _tag: "status", status })
  fireEvent.click(await screen.findByRole("button", { name: "Merge into the project" }))
  expect(await screen.findByText("CONFLICT in a.txt")).toBeTruthy()
})

// ---------- artifacts an agent made ----------

const artifactMeta = { id: "d1", kind: "document", title: "Launch plan", excerpt: "# Launch plan\n\nShip it", ownerType: "agent", ownerId: "a1", chatId: "c1", projectId: null, source: "own", currentVersion: 2, trashedAt: null, hasThumb: false, access: "edit", createdAt: 1, updatedAt: 1 }
const wrote = (tool: string, id: string, over = {}) => ({ tool, args: JSON.stringify({ artifact: id }), status: "ok", result: "", title: tool, ...over })

test("a reply shows one card per artifact it wrote, which opens over the chat and closes with Escape", async () => {
  ctl.answers["/api/artifacts/d1"] = artifactMeta
  await open()
  await push(snapshot([message("m1", { role: "assistant", agentId: "a1", text: "Done", steps: [wrote("zorel_artifact_create", "d1"), wrote("zorel_doc_edit", "d1"), wrote("zorel_doc_edit", "d2", { status: "error" })] })]))
  const card = await waitFor(() => { const el = document.querySelector<HTMLElement>("[data-artifact]"); expect(el).toBeTruthy(); return el! })
  expect(document.querySelectorAll("[data-artifact]")).toHaveLength(1)
  expect(card.textContent).toContain("Launch plan")
  fireEvent.click(card)
  const dialog = await screen.findByRole("dialog", {}, { timeout: 10_000 })
  fireEvent.keyDown(dialog, { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
}, 20_000)

test("a page an agent made runs under its reply where pages run, and opens over the chat", async () => {
  ctl.answers["/api/artifacts/d1"] = { ...artifactMeta, kind: "html", title: "Loan", excerpt: "" }
  await open()
  const shell = platform as { kind: string }
  shell.kind = "web"
  try {
    await push(snapshot([message("m1", { role: "assistant", agentId: "a1", text: "Done", steps: [wrote("zorel_page_write", "d1")] })]))
    const page = await screen.findByRole("region", { name: "Loan" })
    await waitFor(() => expect(ctl.invokes.some(([name, args]) => name === "engine_download" && String((args as { path: string }).path).includes("/api/artifacts/d1/"))).toBe(true))
    fireEvent.click(within(page).getByRole("button", { name: "Expand" }))
    expect(await screen.findByRole("dialog", {}, { timeout: 10_000 })).toBeTruthy()
  } finally {
    shell.kind = "tauri"
  }
}, 20_000)

test("an artifact in the trash draws no card", async () => {
  ctl.answers["/api/artifacts/d1"] = { ...artifactMeta, trashedAt: 5 }
  await open()
  await push(snapshot([message("m1", { role: "assistant", agentId: "a1", text: "Done", steps: [wrote("zorel_artifact_create", "d1")] })]))
  await screen.findByText("Done")
  await waitFor(() => expect(ctl.requests.some(([, p]) => p === "/api/artifacts/d1")).toBe(true))
  expect(document.querySelector("[data-artifact]")).toBeNull()
})

// ---------- attachments ----------

test("a picture in your bubble opens the viewer, whose Open original hands the file to the system; other files open at once", async () => {
  await open()
  await push(snapshot([message("m1", { attachments: [{ id: "img1", name: "shot.png", mime: "image/png", size: 3 }, { id: "doc1", name: "notes.pdf", mime: "application/pdf", size: 9 }] })]))
  const thumb = await screen.findByRole("button", { name: "Attachment: shot.png" })
  await waitFor(() => expect(ctl.invokes).toContainEqual(["engine_download", { path: "/api/attachments/img1" }]))
  fireEvent.click(thumb)
  const viewer = await screen.findByRole("dialog")
  expect(within(viewer).getByText("shot.png")).toBeTruthy()
  fireEvent.click(within(viewer).getByRole("button", { name: "Open original" }))
  await waitFor(() => expect(ctl.invokes).toContainEqual(["open_attachment", { id: "img1", name: "shot.png" }]))
  fireEvent.click(within(viewer).getByRole("button", { name: "Close" }))
  fireEvent.click(screen.getByRole("button", { name: "notes.pdf" }))
  await waitFor(() => expect(ctl.invokes).toContainEqual(["open_attachment", { id: "doc1", name: "notes.pdf" }]))
})

// ---------- the browser an agent used ----------

test("the newest reply that opened a page shows its picture and opens to what was done, an older one only its line, and looking at the tabs shows nothing", async () => {
  const page = { tool: "browser_navigate", args: '{"url":"https://shop.example/x"}', status: "ok", result: "Opened Shop — https://shop.example/x" }
  await open()
  await push(snapshot([
    message("m1", { role: "assistant", agentId: "a1", text: "First", steps: [page], turnId: "t1" }),
    message("m2", { role: "assistant", agentId: "a1", text: "Second", steps: [page], turnId: "t2", at: 2000 }),
    message("m3", { role: "assistant", agentId: "a1", text: "Third", steps: [{ ...page, tool: "browser_tabs", args: "{}" }], turnId: "t3", at: 3000 })
  ]))
  await waitFor(() => expect(screen.getAllByAltText("The browser now")).toHaveLength(1))
  const cards = screen.getAllByRole("region", { name: "Ana's browser: Shop" })
  expect(cards).toHaveLength(2)
  const card = within(cards[1]!)
  expect(card.getByText("shop.example/x")).toBeTruthy()
  const did = card.getByRole("button", { expanded: false })
  expect(did.textContent).toContain("“Shop”")
  fireEvent.click(did)
  expect(card.getAllByRole("listitem")).toHaveLength(1)
  expect(ctl.invokes.filter(([, a]) => String((a as { path?: string }).path).startsWith("/api/browser/picture"))).toEqual([["engine_download", { path: "/api/browser/picture?chat=c1&owner=a1" }]])
})

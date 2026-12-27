import { expect, test } from "bun:test"
import { createEngine, type Transport } from "../index"
import { refusalOf } from "./workspaces"

const chat = (title: string) => ({
  id: "c1", projectId: null, agentIds: ["a1"], title, parentId: null, accountId: null, effort: null, access: null, model: "claude-cli/sonnet",
  modelPinned: false, summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {}, resumeAt: null,
  preview: null, lastAt: null, visibility: "private", people: [], createdAt: 1
})

const recorded = (answer: (method: string, path: string) => unknown) => {
  const sent: { method: string; path: string; body: unknown }[] = []
  const transport: Transport = {
    request: async (method, path, body) => {
      sent.push({ method, path, body })
      return answer(method, path)
    },
    rpc: async (tag, payload) => {
      sent.push({ method: "RPC", path: tag, body: payload })
      return []
    },
    stream: () => () => {}
  }
  return { engine: createEngine(transport), sent }
}

test("a new channel is created, then named", async () => {
  const { engine, sent } = recorded((method) => (method === "POST" ? chat("New chat") : chat("Plan")))
  const made = await engine.workspaces.createChannel("Plan", { projectId: null, agentIds: ["a1"], model: "m" })
  expect(made.chat.title).toBe("Plan")
  expect(made.titled).toBe(true)
  expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(["POST /api/chats", "PATCH /api/chats/c1"])
  expect(sent[1]?.body).toEqual({ title: "Plan" })
})

test("a name that does not stick leaves the channel, and says so", async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    const { engine } = recorded((method) => {
      if (method === "PATCH") throw new Error("offline")
      return chat("New chat")
    })
    const made = await engine.workspaces.createChannel("Plan", { projectId: null, agentIds: [], model: "m" })
    expect(made.titled).toBe(false)
    expect(made.chat.id).toBe("c1")
  } finally {
    console.warn = warn
  }
})

test("an empty name sends no rename", async () => {
  const { engine, sent } = recorded(() => chat("New chat"))
  await engine.workspaces.createChannel("", { projectId: null, agentIds: [], model: "m" })
  expect(sent).toHaveLength(1)
})

test("a decision names the approval, the outcome and the reason", async () => {
  const { engine, sent } = recorded(() => [])
  await engine.approvals.decide("ap1", "approved", "Yes")
  await engine.approvals.decide("ap2", "denied")
  expect(sent[0]).toEqual({ method: "RPC", path: "decide", body: { approvalId: "ap1", outcome: "approved", reason: "Yes" } })
  expect(sent[1]?.body).toEqual({ approvalId: "ap2", outcome: "denied" })
})

test("a folder the engine refuses is said in words, git's own message as it is", () => {
  const say = (reason: string) => `words:${reason}`
  expect(refusalOf({ body: { reason: "missing" } }, say)).toBe("words:missing")
  expect(refusalOf({ body: { message: "fatal: not found" } }, say)).toBe("fatal: not found")
  expect(refusalOf({ body: { message: "fatal: not found", reason: "github_access" } }, say)).toBe("words:github_access")
  expect(refusalOf(new Error("offline"), say)).toBe("offline")
})

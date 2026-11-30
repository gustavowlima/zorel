import { expect, test } from "bun:test"
import { createEngine, EngineError, type RpcTag, type Transport } from "../index.ts"
import { conflictFiles, isApprovalGone } from "./chats.ts"

const message = (id: string, text: string) => ({ id, chatId: "c", role: "assistant", text, agentId: null, accountId: null, model: null, turnId: "t", at: 1, attachments: [], changes: [], steps: [], switches: [], inputTokens: 0, outputTokens: 0, cost: null, durationMs: null, error: null, revertedAt: null, roundOf: null })
const status = { chatId: "c", state: "idle", agentId: null, label: "", unread: false, updatedAt: 1 }

const fake = (rpcs: Array<[RpcTag, unknown]> = [], stream: (onItem: (item: unknown) => void) => void = () => {}): Transport => ({
  request: async () => ({ text: "back" }),
  rpc: async (tag, payload) => {
    rpcs.push([tag, payload])
    return tag === "send" ? { turnId: "t1" } : tag === "steer" ? { joined: true } : null
  },
  stream: (_tag, _payload, onItem) => (stream(onItem), () => {})
})

test("a send carries a client id and only the attachments it has; steer says whether it joined the reply", async () => {
  const rpcs: Array<[RpcTag, unknown]> = []
  const engine = createEngine(fake(rpcs))
  expect(await engine.chats.send("c", { text: "hi" })).toEqual({ turnId: "t1" })
  const sent = rpcs[0]![1] as { clientId: string; attachmentIds?: string[] }
  expect(sent.clientId.length).toBeGreaterThanOrEqual(8)
  expect("attachmentIds" in sent).toBe(false)
  await engine.chats.send("c", { text: "hi", attachmentIds: ["a"] })
  expect((rpcs[1]![1] as { attachmentIds: string[] }).attachmentIds).toEqual(["a"])
  expect(await engine.chats.steer("c", { text: "more" })).toEqual({ joined: true })
  await engine.chats.interrupt("c")
  expect(rpcs.at(-1)).toEqual(["interrupt", { chatId: "c" }])
  await engine.chats.interrupt("c", "t9")
  expect(rpcs.at(-1)).toEqual(["interrupt", { chatId: "c", turnId: "t9" }])
})

test("the event stream decodes a snapshot and a token, and the folded state shows the reply", () => {
  const items: unknown[] = []
  const engine = createEngine(
    fake([], (onItem) => {
      onItem({ _tag: "snapshot", snapshot: { messages: [message("m1", "Hello")], turns: [], partial: [], steps: [], approvals: [], status } })
      onItem({ _tag: "text", turnId: "t", delta: "ignored: no such turn yet" })
    })
  )
  let state = engine.chats.logic.emptyChat
  engine.chats.subscribe("c", (event) => {
    items.push(event)
    state = engine.chats.logic.reduceChat(state, event)
  })
  expect(items.length).toBe(2)
  expect(state.ready && state.messages[0]?.text).toBe("Hello")
})

test("a refusal naming files is read back as those files", () => {
  expect(conflictFiles(new EngineError("conflict", { files: ["a.ts", "b.ts"] }))).toEqual(["a.ts", "b.ts"])
  expect(conflictFiles(new EngineError("conflict", { files: [] }))).toBeUndefined()
  expect(conflictFiles(new Error("boom"))).toBeUndefined()
})

test("a rewind sends the message and whether the later file changes go too", async () => {
  const seen: unknown[] = []
  const engine = createEngine({ ...fake(), request: async (method, path, body) => (seen.push([method, path, body]), { text: "back" }) })
  expect(await engine.chats.rewind("c", "m1", true)).toEqual({ text: "back" })
  expect(seen[0]).toEqual(["POST", "/api/chats/c/rewind", { messageId: "m1", files: true }])
})

test("a decision on a request that already ended is told apart from any other failure", () => {
  expect(isApprovalGone(new EngineError("ApprovalNotFound", { _tag: "ApprovalNotFound", approvalId: "x" }))).toBe(true)
  expect(isApprovalGone(new EngineError("Cause: ApprovalNotFound", undefined))).toBe(true)
  expect(isApprovalGone(new EngineError("boom", undefined))).toBe(false)
  expect(isApprovalGone(new Error("ApprovalNotFound"))).toBe(false)
})

test("moving a memory patches only its scope; an attachment has its own route", async () => {
  const seen: unknown[] = []
  const engine = createEngine({ request: async (m, p, b) => (seen.push([m, p, b]), { id: "m1", scope: "user" }), rpc: async () => null, stream: () => () => {} } as Transport)
  await engine.chats.moveMemory("m 1", "agent:a1").catch(() => {})
  expect(seen).toEqual([["PATCH", "/api/memories/m%201", { scope: "agent:a1" }]])
  expect(engine.chats.attachmentPath("a/b")).toBe("/api/attachments/a%2Fb")
})

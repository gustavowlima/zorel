import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Approval, ChatEvent, ListChanged, ZorelRpc } from "./events"

const decode = Schema.decodeUnknownSync(ChatEvent)
const turn = { id: "t1", chatId: "c1", agentId: "a1", model: "claude-cli/opus", accountId: null, clientId: "client-0001", state: "running", startedAt: 1, endedAt: null, firstTokenAt: null, error: null, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 } }

describe("ChatEvent", () => {
  test("decodes a step with an edit and a handoff", () => {
    const step = decode({
      _tag: "step-finished",
      step: { id: "s1", turnId: "t1", kind: "edit", title: "Edited context.ts", detail: "apps/server/src/memory/context.ts", tool: null, files: ["apps/server/src/memory/context.ts"], status: "ok", startedAt: 1, durationMs: 29_000, changes: [{ path: "apps/server/src/memory/context.ts", added: 84, removed: 31, status: "modified" }], output: "" }
    })
    expect(step._tag).toBe("step-finished")
    expect(decode({ _tag: "handoff", turnId: "t1", from: "a1", to: ["a2"], via: "start_task" })._tag).toBe("handoff")
    expect(decode({ _tag: "turn-started", turn })._tag).toBe("turn-started")
  })

  test("rejects an unknown tag and an invalid turn state", () => {
    expect(() => decode({ _tag: "nope" })).toThrow()
    expect(() => decode({ _tag: "turn-started", turn: { ...turn, state: "paused" } })).toThrow()
  })

  test("the RPC group has the procedures from the architecture", () => {
    expect([...ZorelRpc.requests.keys()].sort()).toEqual(["approvals", "changes", "decide", "expiredApprovals", "interrupt", "notices", "retry", "send", "steer", "subscribeChat", "subscribeStatus"])
  })
})

describe("Approval", () => {
  const decodeApproval = Schema.decodeUnknownSync(Approval)
  const card = { id: "ap1", chatId: "c1", turnId: "t1", stepId: null, agentId: "a1", kind: "tool", tool: "instagram__publish_post", summary: "Ana wants to use instagram__publish_post", args: "{}", cwd: null, alwaysKey: null, createdAt: 1, expiresAt: 2 }

  test("a card from before the plain words still decodes, with none of them", () => {
    const a = decodeApproval(card)
    expect([a.title, a.consequence, a.actionLabel, a.preview, a.outcome, a.decidedAt]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
  })

  test("carries the plain words as catalog keys with values, the masked preview and, when expired, when", () => {
    const words = {
      title: { key: "approval.titles.connector", params: { connector: "Instagram", action: "publish post" } },
      consequence: { key: "approval.consequences.connector", params: { connector: "Instagram" } },
      actionLabel: { key: "approval.actions.publish" },
      preview: '{ "caption": "Nova coleção", "token": "[redacted]" }'
    }
    expect(decodeApproval({ ...card, ...words })).toMatchObject(words)
    expect(decodeApproval({ ...card, outcome: "expired", decidedAt: 3 })).toMatchObject({ outcome: "expired", decidedAt: 3 })
  })

  test("refuses an outcome other than expired and words past their size", () => {
    expect(() => decodeApproval({ ...card, outcome: "approved" })).toThrow()
    expect(() => decodeApproval({ ...card, title: { key: "k".repeat(121) } })).toThrow()
    expect(() => decodeApproval({ ...card, title: { key: "approval.titles.connector", params: { action: "x".repeat(201) } } })).toThrow()
  })
})

describe("ListChanged", () => {
  const decodeList = Schema.decodeUnknownSync(ListChanged)

  test("carries only the name of a list the clients read again", () => {
    for (const list of ["projects", "chats", "agents", "teams", "routines", "memories"] as const) expect(decodeList({ list }).list).toBe(list)
  })

  test("rejects a list the clients don't know", () => {
    expect(() => decodeList({ list: "secrets" })).toThrow()
    expect(() => decodeList({})).toThrow()
  })
})

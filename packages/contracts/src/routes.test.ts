import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Chat } from "./index.ts"
import { ServerInfo, TeamRename } from "./routes.ts"

describe("ServerInfo", () => {
  const decode = Schema.decodeUnknownSync(ServerInfo)

  test("the team's name is optional: a server from before it, or one nobody named, still decodes", () => {
    expect(decode({ mode: "server", needsOwner: true })).toEqual({ mode: "server", needsOwner: true })
    expect(decode({ mode: "server", needsOwner: false, name: "Loja Aurora" }).name).toBe("Loja Aurora")
    expect(() => decode({ mode: "server", needsOwner: false, name: "x".repeat(61) })).toThrow()
  })
})

describe("TeamRename", () => {
  const decode = Schema.decodeUnknownSync(TeamRename)

  test("a name from 1 to 60 characters", () => {
    expect(decode({ name: "Loja Aurora" }).name).toBe("Loja Aurora")
    expect(() => decode({ name: "" })).toThrow()
    expect(() => decode({ name: "x".repeat(61) })).toThrow()
  })
})

describe("Chat", () => {
  const decode = Schema.decodeUnknownSync(Chat)
  const chat = {
    id: "c1", projectId: null, agentIds: ["a1"], title: "Lançamento", parentId: null, accountId: null, effort: null, access: null, model: "x/y", modelPinned: false,
    summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {}, resumeAt: null,
    preview: "Pronto, publiquei.", lastAt: 2, visibility: "private", people: [], createdAt: 1
  }

  test("previewAgentId says who wrote the preview, and is optional for a server from before it", () => {
    expect(decode(chat).previewAgentId).toBeUndefined()
    expect(decode({ ...chat, previewAgentId: "a1" }).previewAgentId).toBe("a1")
    expect(decode({ ...chat, previewAgentId: null }).previewAgentId).toBeNull()
  })
})

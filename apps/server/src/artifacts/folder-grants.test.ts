import { describe, expect, test } from "bun:test"
import { folderLevel, gainsOf, grantsOf, ownGrants, type AccessNode, type FolderShare } from "./folder-grants.ts"
import type { Principal } from "./service.ts"

const node = (id: string, parentId: string | null, over: Partial<AccessNode> = {}): AccessNode => ({ id, name: id, parentId, createdBy: "ana", workspaceLevel: "none", agentsLevel: "none", ...over })
const share = (folderId: string, subjectId: string, level: FolderShare["level"], subject: FolderShare["subject"] = "person"): FolderShare => ({ folderId, subject, subjectId, level })
const caio: Principal = { type: "person", id: "caio", role: "member" }
const ana: Principal = { type: "person", id: "ana", role: "member" }
const root: Principal = { type: "person", id: "root", role: "admin" }
const bot: Principal = { type: "agent", id: "bot", chatId: null }

describe("folder level", () => {
  const all = [node("top", null), node("sub", "top")]
  test("private by default: only the creator, and an admin when the admin rule applies", () => {
    expect(folderLevel({ all, shares: [] }, "sub", caio, true)).toBe("none")
    expect(folderLevel({ all, shares: [] }, "sub", ana, false)).toBe("edit")
    expect(folderLevel({ all, shares: [] }, "sub", root, true)).toBe("edit")
    expect(folderLevel({ all, shares: [] }, "sub", root, false)).toBe("none") // inherited into artifacts: no admin rule
  })
  test("a row or the workspace level reaches the whole subtree; the max of the chain wins", () => {
    const facts = { all: [node("top", null, { workspaceLevel: "view" }), node("sub", "top")], shares: [share("sub", "caio", "edit")] }
    expect(folderLevel(facts, "sub", caio, false)).toBe("edit")
    expect(folderLevel(facts, "top", caio, false)).toBe("view")
    expect(folderLevel(facts, "sub", { type: "person", id: "dora", role: "member" }, false)).toBe("view")
  })
  test("agents: the agents level or their own row", () => {
    expect(folderLevel({ all: [node("a", null, { agentsLevel: "view" })], shares: [] }, "a", bot, false)).toBe("view")
    expect(folderLevel({ all, shares: [share("top", "bot", "edit", "agent")] }, "sub", bot, false)).toBe("edit")
    expect(folderLevel({ all, shares: [] }, "sub", bot, false)).toBe("none")
  })
})

describe("grants and gains", () => {
  const facts = { all: [node("top", null, { workspaceLevel: "view" }), node("sub", "top", { createdBy: "bia" })], shares: [share("sub", "caio", "edit")] }
  test("a chain lists creators, base levels and rows with the folder they come from", () => {
    const g = grantsOf(facts, "sub")
    expect(g.map((x) => [x.subject, x.id ?? "", x.level, x.from])).toEqual([["person", "bia", "edit", "sub"], ["person", "caio", "edit", "sub"], ["person", "ana", "edit", "top"], ["workspace", "", "view", "top"]])
  })
  test("gains are what is above what the artifact already gives", () => {
    const own = ownGrants({ ownerId: "ana", workspaceLevel: "none", agentsLevel: "none" }, [{ subject: "person", subjectId: "caio", level: "view" }])
    const gains = gainsOf(grantsOf(facts, "sub"), own)
    expect(gains.map((x) => [x.subject, x.id ?? "", x.level])).toEqual([["person", "bia", "edit"], ["person", "caio", "edit"], ["workspace", "", "view"]]) // ana is the owner: no gain
    expect(gainsOf(grantsOf(facts, "sub"), [...own, { subject: "workspace", level: "edit" }, { subject: "person", id: "bia", level: "edit" }, { subject: "person", id: "caio", level: "edit" }])).toEqual([])
    expect(gainsOf([], own)).toEqual([])
  })
})

import { expect, test } from "bun:test"
import { type AccessRow, levelOf, type ShareEntry } from "./access.ts"
import type { Principal } from "./service.ts"

const own: AccessRow = { ownerType: "person", ownerId: "ana", source: "own", workspaceLevel: "none", agentsLevel: "none" }
const person = (id: string, role: "owner" | "admin" | "member" = "member"): Principal => ({ type: "person", id, role })
const agent = (id: string): Principal => ({ type: "agent", id, chatId: "c1" })
const facts = (inChat: boolean, agentReaches = false) => ({ inChat, agentReaches })

test("access matrix: people", () => {
  const table: ReadonlyArray<[string, Principal, Partial<AccessRow>, ReadonlyArray<ShareEntry>, boolean, string]> = [
    ["creator edits, not in any chat", person("ana"), {}, [], false, "edit"],
    ["admin edits an own artifact", person("bia", "admin"), {}, [], false, "edit"],
    ["owner role edits an own artifact", person("zed", "owner"), {}, [], false, "edit"],
    ["member outside everything: none", person("caio"), {}, [], false, "none"],
    ["member in the chat edits an own artifact", person("caio"), {}, [], true, "edit"],
    ["member in the chat only views a file", person("caio"), { source: "file" }, [], true, "view"],
    ["admin does not open a private chat's file", person("bia", "admin"), { source: "file" }, [], false, "none"],
    ["workspace view", person("caio"), { workspaceLevel: "view" }, [], false, "view"],
    ["workspace edit", person("caio"), { workspaceLevel: "edit" }, [], false, "edit"],
    ["a row for the person", person("caio"), {}, [{ subject: "person", subjectId: "caio", level: "view" }], false, "view"],
    ["a row for someone else does nothing", person("caio"), {}, [{ subject: "person", subjectId: "dora", level: "edit" }], false, "none"],
    ["the widest of workspace and row", person("caio"), { workspaceLevel: "view" }, [{ subject: "person", subjectId: "caio", level: "edit" }], false, "edit"],
    ["a row of an agent with the same id is not the person's", person("a1"), {}, [{ subject: "agent", subjectId: "a1", level: "edit" }], false, "none"]
  ]
  for (const [name, who, over, shares, inChat, want] of table) expect(levelOf({ ...own, ...over }, shares, who, facts(inChat)), name).toBe(want as never)
})

test("access matrix: agents", () => {
  const table: ReadonlyArray<[string, Principal, Partial<AccessRow>, ReadonlyArray<ShareEntry>, boolean, boolean, string]> = [
    ["agent in the chat edits an own artifact", agent("a1"), {}, [], true, true, "edit"],
    ["agent in the chat only views a file", agent("a1"), { source: "file" }, [], true, true, "view"],
    ["agent out of the chat, base none: hidden", agent("a2"), {}, [], false, false, "none"],
    ["agent out of the chat is hidden even with a row", agent("a2"), {}, [{ subject: "agent", subjectId: "a2", level: "edit" }], false, false, "none"],
    ["agent out of the chat is hidden even when agents have edit", agent("a2"), { agentsLevel: "edit" }, [], false, false, "none"],
    ["agent reaching by project gets the agents level", agent("a3"), { agentsLevel: "view" }, [], false, true, "view"],
    ["the agent that made it edits it", agent("a4"), { ownerType: "agent", ownerId: "a4" }, [], false, true, "edit"],
    ["a row raises an agent that reaches it", agent("a1"), { source: "file" }, [{ subject: "agent", subjectId: "a1", level: "edit" }], true, true, "edit"]
  ]
  for (const [name, who, over, shares, inChat, reaches, want] of table) expect(levelOf({ ...own, ...over }, shares, who, facts(inChat, reaches)), name).toBe(want as never)
})

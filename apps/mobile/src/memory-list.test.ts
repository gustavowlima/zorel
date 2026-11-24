import { expect, test } from "bun:test"
import type { Memory } from "@zorel/contracts"
import { groupsOf, memoryRows, seenBy } from "./memory-list.ts"

const memory = (over: Partial<Memory>): Memory =>
  ({ id: "m", scope: "user", kind: "fact", title: "", text: "", state: "active", origin: "auto", chatId: null, createdAt: 0, confirmedAt: 0, ...over }) as Memory

test("kept first, then forgotten, each newest first; a pending one waits in Pendências", () => {
  const rows = memoryRows([
    memory({ id: "old", state: "active", createdAt: 1 }),
    memory({ id: "new", state: "active", createdAt: 3 }),
    memory({ id: "gone-old", state: "forgotten", createdAt: 2 }),
    memory({ id: "gone-new", state: "forgotten", createdAt: 4 }),
    memory({ id: "waiting", state: "pending", createdAt: 9 })
  ])
  expect(rows.kept.map((m) => m.id)).toEqual(["new", "old"])
  expect(rows.forgotten.map((m) => m.id)).toEqual(["gone-new", "gone-old"])
})

test("a memory's caption names who sees it, and a scope it can't name reads as everyone's", () => {
  const agents = [{ id: "ana", name: "Ana" }]
  const projects = [{ id: "zero", name: "Zero" }]
  expect(seenBy("user", agents, projects)).toEqual({ kind: "all" })
  expect(seenBy("agent:ana", agents, projects)).toEqual({ kind: "agent", name: "Ana" })
  expect(seenBy("project:zero", agents, projects)).toEqual({ kind: "project", name: "Zero" })
  expect(seenBy("agent:gone", agents, projects)).toEqual({ kind: "all" })
  expect(seenBy("project:gone", agents, projects)).toEqual({ kind: "all" })
})

test("the person's memories come first, then one section per agent or project in the order they appear", () => {
  const agents = [{ id: "ana", name: "Ana" }]
  const projects = [{ id: "zero", name: "Zero" }]
  const groups = groupsOf(
    [memory({ id: "1", scope: "agent:ana" }), memory({ id: "2", scope: "project:zero" }), memory({ id: "3", scope: "user" }), memory({ id: "4", scope: "agent:ana" })],
    agents,
    projects
  )
  expect(groups.map((g) => [g.key, g.items.map((m) => m.id)])).toEqual([
    ["all", ["3"]],
    ["agent:Ana", ["1", "4"]],
    ["project:Zero", ["2"]]
  ])
})

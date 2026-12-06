import { expect, test } from "bun:test"
import type { Agent } from "@zorel/contracts"
import { teamAgents } from "./agents-list.ts"

const agent = (over: Partial<Agent>): Agent => ({ id: "a", name: "A", builtin: false, archivedAt: null, ...over }) as Agent

test("the team's agents: not a built-in, not archived, in the server's order", () => {
  const team = teamAgents([
    agent({ id: "ana" }),
    agent({ id: "installer", builtin: "installer" }),
    agent({ id: "old", archivedAt: 5 }),
    agent({ id: "bia" })
  ])
  expect(team.map((a) => a.id)).toEqual(["ana", "bia"])
})

// The Memória screen's rows and captions, the phone's first slice of the desktop's Memória. What the agents kept comes
// first, then what was forgotten, each newest first. A pending memory waits in Pendências, so it is not listed here.
import type { Agent, Memory, Project } from "@zorel/contracts"

export type MemoryRows = { readonly kept: ReadonlyArray<Memory>; readonly forgotten: ReadonlyArray<Memory> }

export const memoryRows = (all: ReadonlyArray<Memory>): MemoryRows => {
  const newest = (a: Memory, b: Memory) => b.createdAt - a.createdAt
  return {
    kept: all.filter((m) => m.state === "active").sort(newest),
    forgotten: all.filter((m) => m.state === "forgotten").sort(newest)
  }
}

// Who sees a memory: everyone (a personal one), one agent, or one project's agents. A scope that names nothing known
// reads as everyone's: a wrong name is worse than a broad caption.
export type Seen = { readonly kind: "all" } | { readonly kind: "agent"; readonly name: string } | { readonly kind: "project"; readonly name: string }

export const seenBy = (
  scope: string,
  agents: ReadonlyArray<Pick<Agent, "id" | "name">>,
  projects: ReadonlyArray<Pick<Project, "id" | "name">>
): Seen => {
  if (scope.startsWith("agent:")) {
    const agent = agents.find((a) => `agent:${a.id}` === scope)
    return agent ? { kind: "agent", name: agent.name } : { kind: "all" }
  }
  if (scope.startsWith("project:")) {
    const project = projects.find((p) => `project:${p.id}` === scope)
    return project ? { kind: "project", name: project.name } : { kind: "all" }
  }
  return { kind: "all" }
}

// Memória's sections: the person's own first ("About you"), then one per agent and per project, in the order they first
// appear (the list comes newest first).
export type MemoryGroup = { readonly key: string; readonly seen: Seen; readonly items: ReadonlyArray<Memory> }

export const groupsOf = (
  list: ReadonlyArray<Memory>,
  agents: ReadonlyArray<Pick<Agent, "id" | "name">>,
  projects: ReadonlyArray<Pick<Project, "id" | "name">>
): ReadonlyArray<MemoryGroup> => {
  const groups = new Map<string, { seen: Seen; items: Memory[] }>()
  for (const m of list) {
    const seen = seenBy(m.scope, agents, projects)
    const key = seen.kind === "all" ? "all" : `${seen.kind}:${seen.name}`
    const g = groups.get(key) ?? { seen, items: [] }
    g.items.push(m)
    groups.set(key, g)
  }
  return [...groups].map(([key, g]) => ({ key, ...g })).sort((a, b) => Number(b.key === "all") - Number(a.key === "all"))
}

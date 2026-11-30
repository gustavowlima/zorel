import { describe, expect, test } from "vitest"
import { canMove, earlierValues, first, insertAfter, moved, node, order, placed, remove, rewired, validate, withConfig, type Graph } from "./model"

const base = (): Graph => ({
  nodes: [
    { id: "trigger", kind: "trigger", x: 0, y: 0, config: { on: "manual" } },
    { id: "agent1", kind: "agent", x: 0, y: 0, config: { prompt: "Summarize" } },
    { id: "end1", kind: "end", x: 0, y: 0, config: {} }
  ],
  edges: [
    { id: "e1", from: "trigger", to: "agent1" },
    { id: "e2", from: "agent1", to: "end1" }
  ]
})
const ids = (g: Graph) => order(g).map((i) => i.node.id)

describe("flow model", () => {
  test("a new routine starts with an agent still to be told", () => {
    const g = first({ on: "manual" })
    expect(ids(g)).toEqual(["trigger", "agent1", "end1"])
    expect(validate(g)?.node).toBe("agent1")
    expect(validate(withConfig(g, "agent1", (c) => { c.prompt = "Summarize" }))).toBeNull()
  })

  test("the canvas moves steps and rewires a path", () => {
    const g = base()
    const m = placed(g, [{ id: "agent1", x: 40, y: 300 }])
    expect([node(m, "agent1")!.x, node(m, "agent1")!.y]).toEqual([40, 300])
    expect(m.edges).toEqual(g.edges)
    const short = rewired(g, "trigger", undefined, "end1")
    expect(node(short, "agent1")).toBeUndefined()
    expect(short.edges).toHaveLength(1)
    expect([short.edges[0]!.from, short.edges[0]!.to]).toEqual(["trigger", "end1"])
  })

  test("inserting puts the step between and a split keeps the rest on yes", () => {
    const { graph: g, id } = insertAfter(base(), "agent1", "condition")
    expect(id).toBe("condition1")
    expect(ids(g)).toEqual(["trigger", "agent1", "condition1", "end1"])
    const o = order(g)
    expect(o[3]!.branch).toBe("yes")
    expect(o[3]!.depth).toBe(1)
    expect(ids(insertAfter(g, "condition1", "agent", "no").graph)).toEqual(["trigger", "agent1", "condition1", "end1", "agent2"])
  })

  test("removing joins the neighbours and drops what no path reaches", () => {
    expect(ids(remove(insertAfter(base(), "agent1", "tool").graph, "tool1"))).toEqual(["trigger", "agent1", "end1"])
    const split = insertAfter(insertAfter(base(), "agent1", "condition").graph, "condition1", "agent", "no").graph
    expect(ids(remove(split, "condition1"))).toEqual(["trigger", "agent1"])
    expect(remove(base(), "trigger")).toEqual(base())
  })

  test("only plain steps on a straight path move", () => {
    const g = insertAfter(base(), "agent1", "check").graph
    expect(canMove(g, "agent1", true)).toBe(true)
    expect(canMove(g, "agent1", false)).toBe(false)
    expect(ids(moved(g, "agent1", true))).toEqual(["trigger", "check1", "agent1", "end1"])
    expect(canMove(g, "end1", false)).toBe(false)
  })

  test("validation names the step and the field left empty", () => {
    expect(validate(base())).toBeNull()
    const p = validate(insertAfter(base(), "agent1", "tool").graph)
    expect([p?.node, p?.field]).toEqual(["tool1", "serverId"])
    expect(validate(withConfig(base(), "trigger", (c) => { c.on = "schedule" }))?.field).toBe("cron")
  })

  test("validation refuses what the contract refuses: loops, strays, doubles, bad connections", () => {
    const loop: Graph = { ...base(), edges: [...base().edges, { id: "e3", from: "end1", to: "agent1" }] }
    expect(validate(loop)?.message).toMatch(/closes its path/)
    const stray: Graph = { ...base(), nodes: [...base().nodes, { id: "agent2", kind: "agent", x: 0, y: 0, config: { prompt: "x" } }] }
    expect(validate(stray)).toMatchObject({ node: "agent2", message: "No path reaches this step." })
    const twice: Graph = { ...base(), edges: [...base().edges, { id: "e3", from: "agent1", to: "end1" }] }
    expect(validate(twice)?.node).toBe("agent1")
    const into: Graph = { ...base(), edges: [{ id: "e1", from: "agent1", to: "trigger" }] }
    expect(validate(into)?.message).toMatch(/into the trigger/)
    const none: Graph = { nodes: [base().nodes[1]!], edges: [] }
    expect(validate(none)?.message).toMatch(/exactly one trigger/)
  })

  test("a value comes only from an earlier step that gives one", () => {
    let g = withConfig(insertAfter(base(), "agent1", "condition").graph, "condition1", (c) => { c.input = { $from: "agent1" } })
    expect(validate(g)).toBeNull()
    expect(earlierValues(g, "condition1").map((n) => n.id)).toEqual(["trigger", "agent1"])
    g = withConfig(g, "condition1", (c) => { c.input = { $from: "end1" } })
    expect(validate(g)?.field).toBe("input")
    g = withConfig(g, "condition1", (c) => { c.input = { $from: "agent1", path: "x" } })
    expect(validate(g)?.message).toBe("Only data can be read by a path.")
  })
})

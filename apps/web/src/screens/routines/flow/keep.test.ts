import { describe, expect, test } from "vitest"
import { freshDelivery } from "./delivery"
import { load, save, type Kept } from "./keep"

const memory = () => {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
}

describe("kept drafts", () => {
  test("what is kept comes back as it was left", () => {
    const store = memory()
    const kept: Kept = {
      argsJson: true,
      new: { a1: { agentId: "a1", name: "Morning", steps: { nodes: [], edges: [] }, delivery: freshDelivery() } },
      edits: { r1: { base: 3, graph: { nodes: [], edges: [] }, delivery: freshDelivery() } }
    }
    save(kept, store)
    expect(load(store)).toEqual(kept)
  })

  test("nothing kept, or a file that does not read, keeps nothing", () => {
    expect(load(memory())).toEqual({ new: {}, edits: {}, argsJson: false })
    const broken = { getItem: () => "{ not json" }
    expect(load(broken)).toEqual({ new: {}, edits: {}, argsJson: false })
    expect(load({ getItem: () => { throw new Error("blocked") } })).toEqual({ new: {}, edits: {}, argsJson: false })
  })
})

import { expect, test } from "vitest"
import type { Approval, TracePart } from "../types"
import { asksOf, CARD, cardView, clock, fitView, lookOf, mapOf, readyOf, retryOf, teamAtWork } from "./team"

const part = (id: string, parentId: string | null, over: Partial<TracePart> = {}): TracePart => ({
  id, agentId: id, parentId, chatId: "c", title: id, review: false, state: "done", turnIds: [`t-${id}`], workedMs: 0, cost: 0, inputTokens: 0, outputTokens: 0,
  checks: [], detail: null, result: null, changes: [], artifacts: [], error: null, ...over
})
const at = (map: ReturnType<typeof mapOf>, id: string) => map.places.find((p) => p.part.id === id)!

test("who leads stands centred over its parts; a part of a part hangs under its own, and no card covers another", () => {
  const map = mapOf([part("nina", null), part("rafa", "nina"), part("sheet", "rafa"), part("prices", "sheet"), part("caio", "nina"), part("search", "caio"), part("search2", "caio"), part("lia", "nina")])
  expect([at(map, "rafa").y, at(map, "caio").y, at(map, "lia").y]).toEqual([116, 116, 116])
  expect(at(map, "sheet")).toMatchObject({ x: 22, y: 200 })
  expect(at(map, "prices")).toMatchObject({ x: 44, y: 284 })
  expect([at(map, "search").y, at(map, "search2").y]).toEqual([200, 284])
  expect(at(map, "nina").x + CARD.width / 2).toBe((at(map, "rafa").x + at(map, "lia").x + CARD.width) / 2)
  for (const a of map.places) for (const b of map.places) if (a !== b) expect(Math.abs(a.x - b.x) >= CARD.width || Math.abs(a.y - b.y) >= CARD.height).toBe(true)
  expect(map.lines.map((l) => l.id).toSorted()).toEqual(["caio", "lia", "prices", "rafa", "search", "search2", "sheet"])
  expect([map.width, map.height]).toEqual([at(map, "lia").x + CARD.width, 284 + CARD.height])
})

test("one part alone is straight under who asked; two the person called stand side by side with no line between them", () => {
  const one = mapOf([part("nina", null), part("rafa", "nina")])
  expect(one.lines[0]!.path).toBe("M112 68V116")
  const two = mapOf([part("nina", null), part("rafa", "nina"), part("caio", null)])
  expect(at(two, "caio")).toMatchObject({ y: 0, x: CARD.width + 20 })
  expect(two.lines).toHaveLength(1)
  expect(mapOf([])).toMatchObject({ places: [], width: 0, height: 0 })
})

test("all of it fits, never larger than life, and the open card stays in sight above a phone's panel", () => {
  const map = mapOf([part("nina", null), ...["a", "b", "c", "d"].map((id) => part(id, "nina"))])
  expect(fitView(map, { width: 2000, height: 900 }).zoom).toBe(1)
  const small = fitView(map, { width: 600, height: 900 })
  expect(map.width * small.zoom).toBeLessThanOrEqual(600)
  const view = cardView(at(map, "d"), map, { width: 360, height: 700 }, 0.5, true)
  expect(at(map, "d").x * view.zoom + view.x).toBeGreaterThanOrEqual(0)
  expect((at(map, "d").x + CARD.width) * view.zoom + view.x).toBeLessThanOrEqual(360)
  expect((at(map, "d").y + CARD.height) * view.zoom + view.y).toBeLessThan(700 * 0.26)
})

test("a part waits for the person only for what its own turns ask; the count leaves out who leads", () => {
  const ask = (id: string, turnId: string, createdAt: number) => ({ id, turnId, createdAt }) as Approval
  const rafa = part("rafa", "nina", { state: "running" })
  expect(lookOf(rafa, [ask("1", "other", 1)])).toBe("running")
  expect(lookOf(rafa, [ask("1", "t-rafa", 1)])).toBe("needs")
  expect(asksOf(rafa, [ask("2", "t-rafa", 2), ask("1", "t-rafa", 1)]).map((a) => a.id)).toEqual(["1", "2"])
  const parts = [part("nina", null), part("x", "nina", { agentId: "x", state: "failed" }), part("x2", "nina", { agentId: "x" }), rafa]
  expect(readyOf(parts)).toEqual({ ready: 1, total: 3 })
  expect(retryOf(parts[1]!, parts)?.id).toBe("x2")
  expect([clock(66_000), clock(3_729_000), clock(-5)]).toEqual(["1:06", "1:02:09", "0:00"])
})

test("the way to the map shows while a team is at work, and goes to that request's own", () => {
  const said = (id: string, role: "user" | "assistant", agentId: string | null = null, turnId: string | null = null) => ({ id, role, agentId, turnId })
  const none = new Set<string>()
  const messages = [said("u1", "user"), said("a1", "assistant", "nina", "t1"), said("u2", "user"), said("a2", "assistant", "nina", "t2")]
  expect(teamAtWork({ messages, lives: [], requests: none })).toBeUndefined()
  expect(teamAtWork({ messages, lives: [{ turnId: "t3", agentId: "nina" }], requests: none })).toBeUndefined() // alone
  expect(teamAtWork({ messages, lives: [{ turnId: "t3", agentId: "rafa" }], requests: none })).toBe("t2")
  expect(teamAtWork({ messages, lives: [], requests: new Set(["u1"]) })).toBe("t1")
  expect(teamAtWork({ messages: [said("u1", "user")], lives: [{ turnId: "t1", agentId: "nina" }], requests: new Set(["u1"]) })).toBe("t1")
})

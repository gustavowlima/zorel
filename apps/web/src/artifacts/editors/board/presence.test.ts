import { applyOps, emptyBoard } from "@zorel/board-core"
import { expect, test } from "vitest"
import * as Y from "yjs"
import type { LiveRoom, Presence } from "../../shell/types"
import { announce, othersOf } from "./presence"

const room = (states: Array<[number, Presence]>, own: number): LiveRoom => {
  const doc = new Y.Doc()
  Object.defineProperty(doc, "clientID", { value: own })
  const map = new Map(states)
  return { doc, awareness: { setLocal: (s) => s && map.set(own, s), states: () => map, onChange: () => () => {} } }
}
const board = (() => {
  const r = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "a" }], () => "el1")
  if (!r.ok) throw new Error("ops")
  return r.board
})()
const me: Presence = { kind: "person", id: "u1", name: "Ana", hue: 200 }

test("another person shows as a cursor, my own state does not", () => {
  const r = room([[1, me], [2, { kind: "person", id: "u2", name: "Bia", hue: 30, cursor: { x: 5, y: 6 } }]], 1)
  expect(othersOf(r, board).cursors).toEqual([{ x: 5, y: 6, name: "Bia", hue: 30, kind: "person" }])
})

test("an agent working on an alias gets a ring on that element and a cursor on it when it has none", () => {
  const agent: Presence = { kind: "agent", id: "a1", name: "Zorel", hue: 270, working: { target: "n1", action: "editing", since: 0 } }
  const o = othersOf(room([[1, me], [3, agent]], 1), board)
  expect(o.working).toEqual([{ id: "el1", hue: 270, label: "Zorel · editing" }])
  expect(o.cursors).toHaveLength(1)
  expect(o.cursors[0]!.kind).toBe("agent")
})

test("announce keeps the identity and adds the pointer and selection; before joining it says nothing", () => {
  const joined = room([[1, me]], 1)
  announce(joined, { x: 1, y: 2 }, ["el1"])
  expect(joined.awareness.states().get(1)).toMatchObject({ name: "Ana", cursor: { x: 1, y: 2 }, selection: ["el1"] })
  const alone = room([], 1)
  announce(alone, { x: 1, y: 2 }, [])
  expect(alone.awareness.states().size).toBe(0)
})

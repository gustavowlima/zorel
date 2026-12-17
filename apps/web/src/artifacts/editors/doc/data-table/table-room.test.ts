import { expect, test } from "vitest"
import type { JoinedRoom } from "@zorel/client"
import { makePool } from "./table-room"

const fake = () => {
  const room = { destroyed: 0, destroy() { this.destroyed++ } }
  return room as unknown as JoinedRoom & { destroyed: number }
}

test("two blocks of one table share one room; the last to leave closes it, and a release counts once", () => {
  const joins: string[] = []
  const rooms = new Map<string, ReturnType<typeof fake>>()
  const pool = makePool((id) => (joins.push(id), rooms.set(id, fake()), rooms.get(id)!))
  const a = pool.acquire("t1")
  const b = pool.acquire("t1")
  const other = pool.acquire("t2")
  expect(joins).toEqual(["t1", "t2"])
  expect(a.joined).toBe(b.joined)
  expect(pool.size()).toBe(2)
  a.release()
  a.release() // a second release of the same hold changes nothing
  expect(rooms.get("t1")!.destroyed).toBe(0)
  b.release()
  expect(rooms.get("t1")!.destroyed).toBe(1)
  expect(pool.size()).toBe(1)
  other.release()
  expect(pool.acquire("t1").joined).not.toBe(a.joined) // gone from the pool: a new join
})

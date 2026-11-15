import { expect, test } from "bun:test"
import { ENDED, LiveSessions } from "./live-sessions.ts"

const soon = () => Date.now() + 60_000
const settled = async (p: Promise<unknown>) => (await Promise.race([p.then(() => true), Bun.sleep(20).then(() => false)])) as boolean

test("ends the connections of a device, a person or a session, and only those", async () => {
  const live = new LiveSessions()
  const phone = live.hold({ personId: "ana", sessionId: "s1", deviceId: "d1", expiresAt: soon() })
  const laptop = live.hold({ personId: "ana", sessionId: "s2", deviceId: "d2", expiresAt: soon() })
  const bia = live.hold({ personId: "bia", sessionId: "s3", deviceId: "d3", expiresAt: soon() })

  expect(live.end({ deviceId: "d1" }, ENDED.removed)).toBe(1)
  expect(await phone.ended).toEqual({ code: 4403, reason: "device_removed" })
  expect(await settled(laptop.ended)).toBe(false)

  expect(live.end({ personId: "ana" }, ENDED.changed)).toBe(1) // the phone is already gone
  expect(await laptop.ended).toEqual({ code: 4409, reason: "access_changed" })
  expect(await settled(bia.ended)).toBe(false)
  expect(live.size).toBe(1)

  expect(live.end({ sessionId: "s3" }, ENDED.removed)).toBe(1)
  expect(live.size).toBe(0)
})

test("a session past its end closes with 4401; one released earlier leaves nothing behind", async () => {
  const live = new LiveSessions()
  const short = live.hold({ personId: "ana", sessionId: "s1", expiresAt: Date.now() + 30 })
  expect(await short.ended).toEqual({ code: 4401, reason: "session_ended" })
  const closed = live.hold({ personId: "ana", sessionId: "s2", expiresAt: Date.now() + 30 })
  closed.release()
  expect(live.size).toBe(0)
  expect(await settled(closed.ended)).toBe(false)
  await Bun.sleep(50)
  expect(await settled(closed.ended)).toBe(false) // its timer went with it
  expect(live.end({ personId: "ana" }, ENDED.removed)).toBe(0)
})

test("a connection ends once: a second reason doesn't replace the first", async () => {
  const live = new LiveSessions()
  const held = live.hold({ personId: "ana", sessionId: "s1", deviceId: "d1", expiresAt: soon() })
  live.end({ deviceId: "d1" }, ENDED.removed)
  live.end({ personId: "ana" }, ENDED.changed)
  expect(await held.ended).toEqual(ENDED.removed)
})

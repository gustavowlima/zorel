import { expect, test } from "vitest"
import { mine, newDevice, pairFailure, phoneAddress, qrRuns, waiting } from "./phone"

const d = (id: string, personId: string, extra = {}) => ({ id, personId, name: id, ...extra })

test("this computer's own phone link counts a new phone without a row for the computer", () => {
  // Desktop mode: every phone on this link is this person's, and there is no computer row to tell whose they are.
  const known = new Set<string>()
  expect(newDevice(known, [], null, true)).toBeUndefined()
  expect(newDevice(known, [d("ip", "bia", { name: "iPhone", kind: "phone" })], null, true)?.name).toBe("iPhone")
})

test("the address shown keeps the path that names this computer", () => {
  const qr = JSON.stringify({ v: 1, url: "http://192.168.0.3:4318/s/abc", code: "8Y8C-HEAS-X5NN", fp: "abc" })
  expect(phoneAddress({ code: "x", qr })).toBe("http://192.168.0.3:4318/s/abc")
  expect(phoneAddress({ code: "x", qr: "not json" })).toBeUndefined()
  expect(phoneAddress({ code: "x" })).toBeUndefined()
})

test("a device that was not there is the phone that read the QR", () => {
  const before = [d("mac", "bia")]
  const known = new Set(before.map((x) => x.id))
  expect(newDevice(known, before, "mac", false)).toBeUndefined()
  const after = [...before, d("ip", "bia", { name: "iPhone de Bia", kind: "phone" })]
  expect(newDevice(known, after, "mac", false)?.name).toBe("iPhone de Bia")
})

test("someone else's new device is not this person's phone", () => {
  // An admin's list holds everyone's: Ana connecting her phone while Bia's QR shows isn't Bia's phone.
  const before = [d("mac", "bia"), d("pc", "ana")]
  const known = new Set(before.map((x) => x.id))
  expect(newDevice(known, [...before, d("ip-ana", "ana")], "mac", false)).toBeUndefined()
  // Without this computer's row, nobody can tell whose a new device is.
  expect(newDevice(known, [d("ip-bia", "bia")], "mac", false)).toBeUndefined()
})

test("the list shows the devices of this computer's person, or all when it cannot tell", () => {
  const all = [d("mac", "bia"), d("pc", "ana"), d("ip", "bia")]
  expect(mine(all, "mac").map((x) => x.id)).toEqual(["mac", "ip"])
  expect(mine(all, null).map((x) => x.id)).toEqual(["mac", "pc", "ip"])
})

test("a QR waits until it is used or it ends", () => {
  const live = { code: "x", expiresAt: 2000 }
  expect(waiting(live, undefined, 1000)).toBe(true)
  expect(waiting(live, undefined, 3000)).toBe(false)
  expect(waiting({ code: "x" }, undefined, 3000)).toBe(true) // the server did not say when it ends
  expect(waiting(live, d("ip", "bia"), 1000)).toBe(false)
  expect(waiting(undefined, undefined, 1000)).toBe(false)
})

test("the QR is dark runs inside a margin of two modules", () => {
  const qr = qrRuns("zorel://pair?url=https%3A%2F%2Fa.example&code=ABCD-EFGH-JKMN")
  expect(qr).toBeDefined()
  expect(qr!.runs.every(([x, y, n]) => x >= 2 && y >= 2 && x + n <= qr!.size - 2)).toBe(true)
  expect(qr!.runs.length).toBeGreaterThan(20)
})

test("a computer with no network address says so; any other failure is a failure", () => {
  expect(pairFailure({ body: { error: "no_network" } })).toBe("noAddress")
  expect(pairFailure({ body: { error: "phone_link_not_ready" } })).toBe("failed")
  expect(pairFailure(new Error("x"))).toBe("failed")
  expect(pairFailure(null)).toBe("failed")
})

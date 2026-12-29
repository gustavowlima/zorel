import { describe, expect, test } from "bun:test"
import { LOCAL_ACTOR } from "#server/access/access"
import { devicesAnswer, pairingAnswer, revokeAnswer } from "./phone-routes"
import type { PhoneLink } from "./relay-start"

// A phone link with only what the answers read: its code, its phones and whether a phone can be taken back.
function link(over: Partial<Record<"pairing" | "phones" | "revoke", unknown>> = {}) {
  return {
    pairing: () => ({ code: "XXXX-XXXX-XXXX", expiresAt: 1_700_000_600_000, qr: "{}", link: "zorel://pair?x=1" }),
    phones: () => [{ id: "p1", name: "Celular da Ana", kind: "phone", state: "active", createdAt: 1, model: null, os: null, usedAt: null }],
    revoke: (id: string) => id === "p1",
    ...over
  } as unknown as PhoneLink
}

describe("the desktop's phone pairing answers", () => {
  test("before the phone link is up, every answer says so (503)", () => {
    expect(pairingAnswer(undefined).status).toBe(503)
    expect(devicesAnswer(undefined).status).toBe(503)
    expect(revokeAnswer(undefined, "p1").status).toBe(503)
  })

  test("a code is the link's pairing, as it is made", () => {
    const answer = pairingAnswer(link())
    expect(answer.status).toBe(200)
    expect(answer.body).toEqual({ code: "XXXX-XXXX-XXXX", expiresAt: 1_700_000_600_000, qr: "{}", link: "zorel://pair?x=1" })
  })

  test("the name typed in the dialog reaches the code, trimmed; an empty one is none", () => {
    const names: Array<string | undefined> = []
    const named = link({ pairing: (n?: string) => (names.push(n), { code: "C", expiresAt: 1, qr: "{}", link: "l" }) })
    pairingAnswer(named, { name: "  Work iPhone " })
    pairingAnswer(named, { name: "  " })
    pairingAnswer(named, null)
    expect(names).toEqual(["Work iPhone", undefined, undefined])
  })

  test("a computer with no network address gives no code (409): a phone couldn't reach it", () => {
    expect(pairingAnswer(link({ pairing: () => undefined }))).toEqual({ status: 409, body: { error: "no_network" } })
  })

  test("the phones are listed in the devices list's shape, as this person's", () => {
    const answer = devicesAnswer(link())
    expect(answer.status).toBe(200)
    expect(answer.body).toEqual({
      devices: [{ id: "p1", name: "Celular da Ana", kind: "phone", state: "active", createdAt: 1, model: null, os: null, personId: LOCAL_ACTOR.id, usedAt: null }]
    })
  })

  test("taking a phone back answers 200 for one of this computer's, 404 for anything else", () => {
    expect(revokeAnswer(link(), "p1")).toEqual({ status: 200, body: { ok: true } })
    expect(revokeAnswer(link(), "someone-else")).toEqual({ status: 404, body: { error: "not_found" } })
  })
})

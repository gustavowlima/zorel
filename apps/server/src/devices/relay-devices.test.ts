import { describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { p256 } from "@noble/curves/nist.js"
import { readdirSync, readFileSync } from "node:fs"
import { LOCAL_ACTOR } from "#server/access/access"
import { issueCode } from "./pairing"
import { claimPhone, deviceKeys, listPhones, phoneCode, pointOf, revokePhone } from "./relay-devices"

// The real schema: every migration, in order, into a fresh database.
function memoryDb() {
  const db = new Database(":memory:")
  const dir = new URL("../../drizzle/", import.meta.url)
  for (const folder of readdirSync(dir).sort()) db.exec(readFileSync(new URL(`${folder}/migration.sql`, dir), "utf8"))
  return db
}

const claimOf = (code: string, deviceId = "phone-1") => ({
  deviceId,
  publicKey: p256.getPublicKey(p256.utils.randomSecretKey(), false),
  code,
  name: "Gustavo's iPhone",
  kind: "phone" as const
})

describe("the desktop's paired phones", () => {
  test("a claim with the desktop's code stores the phone, and its key is then the one the sealing checks", () => {
    const db = memoryDb()
    const code = phoneCode(db).code
    const claim = claimOf(code)
    expect(claimPhone(db, claim)).toBe(true)
    expect(deviceKeys(db)("phone-1")).toEqual(claim.publicKey)
  })

  test("a code works once", () => {
    const db = memoryDb()
    const code = phoneCode(db).code
    expect(claimPhone(db, claimOf(code, "phone-1"))).toBe(true)
    expect(claimPhone(db, claimOf(code, "phone-2"))).toBe(false)
    expect(deviceKeys(db)("phone-2")).toBeUndefined()
  })

  test("an unknown code is refused and stores nothing", () => {
    const db = memoryDb()
    expect(claimPhone(db, claimOf("NOT-A-CODE"))).toBe(false)
    expect(deviceKeys(db)("phone-1")).toBeUndefined()
  })

  test("a code issued for someone else is refused", () => {
    const db = memoryDb()
    const code = issueCode(db, { personId: "someone-else" }).code
    expect(claimPhone(db, claimOf(code))).toBe(false)
    expect(deviceKeys(db)("phone-1")).toBeUndefined()
  })

  test("a revoked phone's key is no longer known", () => {
    const db = memoryDb()
    expect(claimPhone(db, claimOf(phoneCode(db).code))).toBe(true)
    revokePhone(db, "phone-1")
    expect(deviceKeys(db)("phone-1")).toBeUndefined()
  })

  test("the list shows the local owner's phones, with their state", () => {
    const db = memoryDb()
    expect(claimPhone(db, claimOf(phoneCode(db).code))).toBe(true)
    revokePhone(db, "phone-1")
    const listed = listPhones(db) as Array<{ id: string; state: string; createdAt: number }>
    expect(listed.map((p) => [p.id, p.state])).toEqual([["phone-1", "revoked"]])
    expect(LOCAL_ACTOR.id).toBe("local")
  })

  test("a stored key reads back as the point it was made from", () => {
    const point = p256.getPublicKey(p256.utils.randomSecretKey(), false)
    const db = memoryDb()
    expect(claimPhone(db, { ...claimOf(phoneCode(db).code), publicKey: point })).toBe(true)
    expect(pointOf(JSON.stringify({ kty: "EC", crv: "P-256", x: Buffer.from(point.slice(1, 33)).toString("base64url"), y: Buffer.from(point.slice(33, 65)).toString("base64url") }))).toEqual(point)
  })

  test("the name given when the code was made names the phone, not the one the phone sends", () => {
    const db = memoryDb()
    expect(claimPhone(db, claimOf(phoneCode(db, "Work iPhone").code))).toBe(true)
    expect(listPhones(db).map((p) => p.name)).toEqual(["Work iPhone"])
  })

  test("a re-pair from the same install replaces the older phone; another install or none stays", () => {
    const db = memoryDb()
    const claim = (id: string, installationId?: string) => claimPhone(db, { ...claimOf(phoneCode(db).code, id), installationId })
    expect(claim("old", "install-a")).toBe(true)
    expect(claim("other", "install-b")).toBe(true)
    expect(claim("bare")).toBe(true)
    expect(claim("new", "install-a")).toBe(true)
    const states = Object.fromEntries(listPhones(db).map((p) => [p.id, p.state]))
    expect(states).toEqual({ old: "revoked", other: "active", bare: "active", new: "active" })
    expect(deviceKeys(db)("old")).toBeUndefined()
  })
})

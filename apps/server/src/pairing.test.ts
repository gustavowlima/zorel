import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { pairingCodeKey } from "@zorel/contracts/security-words"
import { codeKey, issueCode, newCode, peekCode, useCode } from "./pairing.ts"
import { envOf } from "./setup/plan.ts"

const db = () => {
  const d = new Database(":memory:")
  d.exec("CREATE TABLE pairing_codes (hash TEXT PRIMARY KEY, person_id TEXT, role TEXT, device_name TEXT, email TEXT, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)")
  return d
}

test("a code is typed by hand: XXXX-XXXX-XXXX, forgiving case, dashes and look-alikes", () => {
  expect(newCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  expect(codeKey(" k7q4-m2xb 9trd ")).toBe("K7Q4M2XB9TRD")
  expect(codeKey("oi1l-0000-1111")).toBe(codeKey("0111-0000-1111"))
  // The safety words hash the code as this compares it, so both devices get the same words from what each one has.
  for (const typed of [" k7q4-m2xb 9trd ", "oi1l-0000-1111", newCode()]) expect(pairingCodeKey(typed)).toBe(codeKey(typed))
})

test("a code works once, until it expires", () => {
  const d = db()
  const plain = issueCode(d, { personId: "p1" })
  expect(useCode(d, plain.code.toLowerCase())).toEqual({ personId: "p1" })
  expect(useCode(d, plain.code)).toBeUndefined() // used
  expect(useCode(d, issueCode(d, { personId: "p2" }, -1).code)).toBeUndefined() // expired
  expect(useCode(d, "AAAA-BBBB-CCCC")).toBeUndefined()
})

test("an invite names a role, not a person, and can be looked at before it's spent", () => {
  const d = db()
  const invite = issueCode(d, { role: "member" })
  expect(peekCode(d, invite.code)).toEqual({ role: "member" })
  expect(peekCode(d, invite.code)).toEqual({ role: "member" }) // looking doesn't spend it
  expect(useCode(d, invite.code)).toEqual({ role: "member" })
  expect(peekCode(d, invite.code)).toBeUndefined()
})

test("zorel.env reads as KEY=value, comments and blanks skipped", () => {
  expect(envOf("# made by setup\nZOREL_HOME=/var/lib/zorel/data\n\nZOREL_PUBLIC_URL=https://z.example.com\n")).toEqual({
    ZOREL_HOME: "/var/lib/zorel/data",
    ZOREL_PUBLIC_URL: "https://z.example.com"
  })
})

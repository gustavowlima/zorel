import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { pairingCode } from "@zorel/contracts/invite"
import { issueCode, newCode, peekCode, useCode } from "./pairing"
import { envOf } from "#server/setup/plan"

const db = () => {
  const d = new Database(":memory:")
  d.exec("CREATE TABLE pairing_codes (hash TEXT PRIMARY KEY, person_id TEXT, role TEXT, device_name TEXT, email TEXT, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)")
  return d
}

test("a code is typed by hand: XXXX-XXXX-XXXX, and the clients read it as it was made", () => {
  const code = newCode()
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  expect(pairingCode(code.toLowerCase())).toBe(code)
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

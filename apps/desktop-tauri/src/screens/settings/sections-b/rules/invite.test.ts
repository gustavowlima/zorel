import { expect, test } from "vitest"
import { claimTarget, hostOf, mayPair, pairingCode, parseInvite, serverFrom, serverOrigin, verdictLine } from "./invite"

const FP = "R4ELcVLBUcuyZhe0axjRdImTY2qWzdEQoD7tf1EtSvY"

test("a server-made link reads back", () => {
  const link = `zorel://pair?url=https%3A%2F%2Fteam.example.com&code=ABCD-EFGH-JKMN&fp=${FP}`
  expect(parseInvite(link)).toEqual({ url: "https://team.example.com", code: "ABCD-EFGH-JKMN", fp: FP })
  expect(parseInvite(`  ZOREL://PAIR/?code=abcd efgh jkmn&url=team.example.com:8443/x&fp=${FP}\n`)).toEqual({
    url: "https://team.example.com:8443",
    code: "ABCD-EFGH-JKMN",
    fp: FP
  })
})

test("the fingerprint is optional but never malformed", () => {
  const base = "zorel://pair?url=https://a.example&code=ABCDEFGHJKMN"
  expect(parseInvite(base)).toEqual({ url: "https://a.example", code: "ABCD-EFGH-JKMN", fp: undefined })
  expect(parseInvite(`${base}&fp=short`)).toBeUndefined()
  expect(parseInvite(`${base}&fp=+${FP.slice(1)}`)).toBeUndefined() // not base64url
})

test("anything else is not an invite", () => {
  const fp = `&fp=${FP}`
  for (const bad of [
    "",
    "ABCD-EFGH-JKMN",
    `https://pair?url=https://a.example&code=ABCDEFGHJKMN${fp}`,
    `zorel://open?url=https://a.example&code=ABCDEFGHJKMN${fp}`,
    `zorel://pair?url=http://a.example&code=ABCDEFGHJKMN${fp}`, // plain http off this machine
    `zorel://pair?url=https://me@a.example&code=ABCDEFGHJKMN${fp}`,
    `zorel://pair?url=https://a.example&code=ABCD${fp}`,
    `zorel://pair?url=https://a.example&code=ABCD-EFGH-JKMU${fp}`, // U is not Crockford
    `zorel://pair?url=https%3A%2F%2Fa.example&code=%E0%A4%A${fp}`, // a broken %-escape
    "zorel://pair"
  ]) {
    expect(parseInvite(bad), bad).toBeUndefined()
  }
})

test("http is only for this machine", () => {
  const link = (url: string) => `zorel://pair?url=${url}&code=ABCDEFGHJKMN`
  expect(parseInvite(link("http://localhost:4317"))).toBeDefined()
  expect(parseInvite(link("http://127.0.0.1:4317"))).toBeDefined()
  expect(parseInvite(link("http://[::1]:4317"))).toBeDefined()
  expect(parseInvite(link("http://192.168.0.2:4317"))).toBeUndefined()
})

test("a code reads as the server compares it", () => {
  expect(pairingCode("abcd-efgh-jkmn")).toBe("ABCD-EFGH-JKMN")
  expect(pairingCode("o1il oooo 2345")).toBe("0111-0000-2345")
  expect(pairingCode("ABCD-EFGH-JKM")).toBeUndefined()
  expect(pairingCode("ABCD-EFGH-JKMNP")).toBeUndefined()
})

test("an address without a scheme is https", () => {
  expect(serverOrigin("team.example.com")).toBe("https://team.example.com")
  expect(serverOrigin("http://localhost:4317")).toBe("http://localhost:4317")
  expect(serverOrigin("ftp://team.example.com")).toBeUndefined()
  expect(serverOrigin("")).toBeUndefined()
})

test("a pasted address is a server only over https or on this machine", () => {
  expect(serverFrom(" https://Team.Example.com/chats/1 ")).toBe("https://team.example.com")
  expect(serverFrom("https://team.example.com:443")).toBe("https://team.example.com")
  expect(serverFrom("https://team.example.com:8443/")).toBe("https://team.example.com:8443")
  expect(serverFrom("http://localhost:4317")).toBe("http://localhost:4317")
  expect(serverFrom("http://[::1]:4317/x")).toBe("http://[::1]:4317")
  expect(serverFrom("http://team.example.com")).toBeUndefined()
  expect(serverFrom("https://me:pw@team.example.com")).toBeUndefined()
  expect(serverFrom("ftp://team.example.com")).toBeUndefined()
  expect(serverFrom("team.example.com")).toBeUndefined()
  expect(serverFrom("https://")).toBeUndefined()
  expect(serverFrom("https://team.example.com:80x")).toBeUndefined()
})

test("the host and what may pair", () => {
  expect(hostOf("https://team.example.com")).toBe("team.example.com")
  expect(mayPair("verified") && mayPair("unverified")).toBe(true)
  expect(mayPair("wrongServer") || mayPair("notAServer") || mayPair("unreachable")).toBe(false)
})

const form = { byHand: false, pasted: "", address: "", code: "", nameNeeded: false, name: "" }

test("what the dialog claims: the invite, or the typed address and code, and the name when asked", () => {
  const link = `zorel://pair?url=https://a.example&code=ABCDEFGHJKMN&fp=${FP}`
  expect(claimTarget({ ...form, pasted: link })).toEqual({ ok: true, origin: "https://a.example", code: "ABCD-EFGH-JKMN", fp: FP })
  expect(claimTarget(form)).toEqual({ ok: false, key: "servers.inviteNeeded" })
  expect(claimTarget({ ...form, pasted: "ABCD-EFGH-JKMN" })).toEqual({ ok: false, key: "servers.inviteInvalid" })
  expect(claimTarget({ ...form, pasted: link, nameNeeded: true })).toEqual({ ok: false, key: "servers.nameNeeded" })
  expect(claimTarget({ ...form, pasted: link, nameNeeded: true, name: "Bia" }).ok).toBe(true)
  const hand = { ...form, byHand: true }
  expect(claimTarget({ ...hand, address: "nope", code: "x" })).toEqual({ ok: false, key: "servers.invalid" })
  expect(claimTarget({ ...hand, address: "https://a.example", code: " " })).toEqual({ ok: false, key: "servers.codeNeeded" })
  expect(claimTarget({ ...hand, address: "https://a.example", code: " K7Q4 " })).toEqual({ ok: true, origin: "https://a.example", code: "K7Q4", fp: undefined })
})

test("the line under an invite says what its server answered", () => {
  expect(verdictLine("a.example", undefined)).toEqual({ key: "servers.checking", host: "a.example", bad: false })
  expect(verdictLine("a.example", "verified").bad).toBe(false)
  expect(verdictLine("a.example", "wrongServer")).toMatchObject({ key: "servers.wrongServer", bad: true })
  expect(verdictLine("a.example", "unreachable")).toMatchObject({ key: "servers.noAnswer", bad: true })
})

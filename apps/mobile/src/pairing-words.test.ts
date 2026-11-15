// The words a pairing without the team's fingerprint shows (a typed code, an invite without fp): the contract's six, in
// the app's language; nothing (so the phone refuses to keep the pairing) when there's nothing to compare.
import { expect, test } from "bun:test"
import { SECURITY_WORDS, securityWords } from "@zorel/contracts/security-words"
import { parseInviteLink, parsePairing } from "./pairing.ts"
import { needsWords, wordsFor } from "./pairing-words.ts"

const FP = "q0X3m2S9a8b7c6d5e4f3g2h1i0j9k8l7m6n5o4p3q2r"

test("six words from the fingerprint and the code, in the app's language", () => {
  const pt = wordsFor(FP, "K7Q4-M2XB-9TRD", "pt-BR")
  expect(pt).toEqual(securityWords(FP, "K7Q4-M2XB-9TRD", "pt-BR"))
  expect(pt).toHaveLength(6)
  for (const w of pt ?? []) expect(SECURITY_WORDS["pt-BR"]).toContain(w)
  // The code as typed on the phone gives the computer's words.
  expect(wordsFor(FP, "k7q4 m2xb 9trd", "pt-BR")).toEqual(pt)
  expect(wordsFor(FP, "K7Q4-M2XB-9TRD", "en")).toEqual(securityWords(FP, "K7Q4-M2XB-9TRD", "en"))
})

test("another server key, other words; nothing to compare, nothing kept", () => {
  expect(wordsFor(`${FP.slice(0, 42)}s`, "K7Q4-M2XB-9TRD", "en")).not.toEqual(wordsFor(FP, "K7Q4-M2XB-9TRD", "en"))
  expect(wordsFor("short", "K7Q4-M2XB-9TRD", "en")).toBeUndefined()
  expect(wordsFor(FP, "--", "en")).toBeUndefined()
})

test("the words show for every pairing without the fingerprint: a typed code, an invite without fp; not the QR", () => {
  const qr = parsePairing(JSON.stringify({ v: 1, url: "https://zorel.example.com", code: "K7Q4-M2XB-9TRD", fp: FP }))
  expect(qr && needsWords(qr)).toBe(false)
  expect(needsWords({ url: "https://zorel.example.com", code: "K7Q4-M2XB-9TRD" })).toBe(true) // typed by hand
  const bare = parseInviteLink("zorel://pair?url=https%3A%2F%2Fzorel.example.com&code=K7Q4-M2XB-9TRD")
  expect(bare && needsWords(bare)).toBe(true)
  const signed = parseInviteLink(`zorel://pair?url=https%3A%2F%2Fzorel.example.com&code=K7Q4-M2XB-9TRD&fp=${FP}`)
  expect(signed && needsWords(signed)).toBe(false)
})

import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { pairingCodeKey, SECURITY_WORDS, SECURITY_WORDS_COUNT, securityWords, securityWordsText } from "./security-words.ts"

// A fingerprint as devices.ts makes it: base64url SHA-256 of the server's public key.
const fingerprintOf = (seed: string) => createHash("sha256").update(seed).digest("base64url")
const FP = fingerprintOf("server key")
const CODE = "K7Q4-M2XB-9TRD"

describe("security words", () => {
  test("each list has 256 different plain lowercase words, one per byte value", () => {
    for (const list of Object.values(SECURITY_WORDS)) {
      expect(list.length).toBe(256)
      expect(new Set(list).size).toBe(256)
      expect(list.every((w) => /^[a-z]{2,10}$/.test(w))).toBe(true)
    }
  })

  test("six words from SHA-256 over the fingerprint and the code; the same positions in every language", () => {
    const digest = createHash("sha256").update(`zorel-words\n${FP}\nK7Q4M2XB9TRD`).digest()
    expect(securityWordsText(FP, CODE)).toBe(`zorel-words\n${FP}\nK7Q4M2XB9TRD`)
    expect(SECURITY_WORDS_COUNT).toBe(6)
    expect(securityWords(FP, CODE, "en")).toEqual([...digest.subarray(0, 6)].map((b) => SECURITY_WORDS.en[b]!))
    expect(securityWords(FP, CODE, "pt-BR")).toEqual([...digest.subarray(0, 6)].map((b) => SECURITY_WORDS["pt-BR"][b]!))
    expect(securityWords(FP, CODE, "en", 4)).toEqual(securityWords(FP, CODE, "en").slice(0, 4))
  })

  test("the code as typed on the phone gives the computer's words: case, spaces, dashes and i/l/o don't matter", () => {
    for (const typed of [" k7q4 m2xb 9trd ", "K7Q4M2XB9TRD", "k7q4-m2xb-9trd"]) expect(securityWords(FP, typed)).toEqual(securityWords(FP, CODE))
    expect(pairingCodeKey("oi1l-0000-1111")).toBe("0111-0000-1111".replaceAll("-", ""))
  })

  test("another code or another server gives other words: they can't be matched before the code is seen (QA D3)", () => {
    expect(securityWords(FP, "K7Q4-M2XB-9TRE")).not.toEqual(securityWords(FP, CODE))
    expect(securityWords(fingerprintOf("look-alike key"), CODE)).not.toEqual(securityWords(FP, CODE))
  })

  test("a value that isn't a fingerprint, or no code, is refused rather than hashed", () => {
    expect(() => securityWords("short", CODE)).toThrow("not a fingerprint")
    expect(() => securityWords(FP, " - ")).toThrow("no code")
  })
})

import { describe, expect, test } from "bun:test"
import { SECURITY_WORDS, SECURITY_WORDS_COUNT, securityWords } from "./security-words.ts"

// A fingerprint as devices.ts makes it: base64url of 32 bytes.
const fingerprintOf = (bytes: ReadonlyArray<number>) => Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => bytes[i] ?? 0)).toString("base64url")

describe("security words", () => {
  test("each list has 256 different plain lowercase words, one per byte value", () => {
    for (const list of Object.values(SECURITY_WORDS)) {
      expect(list.length).toBe(256)
      expect(new Set(list).size).toBe(256)
      expect(list.every((w) => /^[a-z]{2,10}$/.test(w))).toBe(true)
    }
  })

  test("the fingerprint's first bytes pick the words: the same positions in every language", () => {
    const fp = fingerprintOf([0, 1, 255, 76, 9])
    expect(securityWords(fp, "pt-BR")).toEqual(["abelha", "alce", SECURITY_WORDS["pt-BR"][255], SECURITY_WORDS["pt-BR"][76]])
    expect(securityWords(fp, "en")).toEqual(["ant", "bear", SECURITY_WORDS.en[255], SECURITY_WORDS.en[76]])
    expect(securityWords(fp, "en", 3)).toHaveLength(3)
    expect(SECURITY_WORDS_COUNT).toBe(4)
  })

  test("a fingerprint that differs in any of those bytes gives different words", () => {
    const base = [10, 20, 30, 40]
    for (let i = 0; i < SECURITY_WORDS_COUNT; i++) {
      const other = [...base]
      other[i] = base[i]! + 1
      expect(securityWords(fingerprintOf(other), "pt-BR")).not.toEqual(securityWords(fingerprintOf(base), "pt-BR"))
    }
  })
})

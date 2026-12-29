import { expect, test } from "bun:test"
import { codeKey, pairingCode } from "./invite"

test("a code is compared without case, spaces or dashes, and its look-alikes read as digits", () => {
  expect(codeKey(" k7q4-m2xb 9trd ")).toBe("K7Q4M2XB9TRD")
  expect(codeKey("oi1l-0000-1111")).toBe("011100001111")
})

test("a typed code is shown as the server makes it, and a typo is refused", () => {
  expect(pairingCode("k7q4 m2xb 9trd")).toBe("K7Q4-M2XB-9TRD")
  expect(pairingCode("o1il oooo 2345")).toBe("0111-0000-2345")
  expect(pairingCode("K7Q4-M2XB-9TR")).toBeUndefined() // too short
  expect(pairingCode("K7Q4-M2XB-9TRDP")).toBeUndefined() // too long
  expect(pairingCode("UUUU-M2XB-9TRD")).toBeUndefined() // no U in the alphabet
})

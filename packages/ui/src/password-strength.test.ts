import { describe, expect, test } from "bun:test"
import { passwordStrength as s } from "./password-strength"

describe("passwordStrength", () => {
  test("empty has no level", () => expect(s("")).toEqual({}))
  test("short is very weak and asks for length", () => expect(s("Ab1!")).toEqual({ level: 0, hint: "longer" }))
  test("only digits never passes weak", () => expect(s("48271950362817").level).toBeLessThanOrEqual(1))
  test("a sequence is very weak", () => {
    expect(s("1234567890123456").level).toBe(0)
    expect(s("abcdefghijklmnop").level).toBe(0)
    expect(s("qwertyuiopasdfgh").level).toBe(0)
  })
  test("a repetition is very weak", () => {
    expect(s("aaaaaaaaaaaaaaaa").level).toBe(0)
    expect(s("abababababababababababab")).toEqual({ level: 1, hint: "patterns" })
    expect(s("Ab1!Ab1!Ab1!Ab1!")).toEqual({ level: 1, hint: "patterns" })
    expect(s("Ab1!Ab1!Ab1!Ab1!Ab")).toEqual({ level: 1, hint: "patterns" })
  })
  test("common passwords stay weak", () => {
    expect(s("demo12345678")).toEqual({ level: 1, hint: "common" })
    expect(s("password")).toEqual({ level: 1, hint: "common" })
    expect(s("Password1234!").level).toBeLessThanOrEqual(1)
    expect(s("12345678").level).toBe(0)
  })
  test("name or e-mail inside is weak", () => {
    expect(s("MariaSilva!9382x", ["Maria Silva"])).toMatchObject({ level: 1, hint: "identity" })
    expect(s("joaopedro-7391-zq", [undefined, "joaopedro@x.com"]).level).toBe(1)
    expect(s("JoLi-R9yKv-N4p6Q", ["Jo Li"]).hint).toBe("identity")
    expect(s("joaopedro-7391-zq", ["João Pedro"]).hint).toBe("identity")
    expect(s("joaopedro-7391-zq").level).toBe(3)
  })
  test("long and mixed is strong without a hint", () => expect(s("Tr0ub4dor&3-horse-staple")).toEqual({ level: 3 }))
  test("12 chars with two classes is good", () => expect(s("kQ7mP2xW9vLt")).toMatchObject({ level: 2 }))
  test("only lowercase asks to mix", () => expect(s("zxqjvkhwpmbn")).toEqual({ level: 1, hint: "mix" }))
})

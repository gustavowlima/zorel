import { describe, expect, test } from "vitest"
import { pastedEmbed } from "./embed-paste"

describe("pasted embed link", () => {
  test("a link on its own is an embed; text, two words and itself are not", () => {
    expect(pastedEmbed("zorel://artifact/abc")?.artifact).toBe("abc")
    expect(pastedEmbed("#/artifacts/abc?section=p1/s2")?.target).toEqual({ kind: "section", id: "p1/s2" })
    expect(pastedEmbed("see zorel://artifact/abc")).toBeNull()
    expect(pastedEmbed("hello")).toBeNull()
    expect(pastedEmbed("zorel://artifact/abc", "abc")).toBeNull()
  })
})

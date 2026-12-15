import { describe, expect, test } from "vitest"
import { parseRef } from "@zorel/doc-core"
import { filterTargets, linkTargets } from "./link-picker"

const pages = [{ id: "p1", title: "Plano" }, { id: "k3f9aa", title: "" }]
const heads = (id: string) => (id === "p1" ? [{ id: "abcd1234", level: 1, text: "Riscos" }] : [])

describe("link picker targets", () => {
  const all = linkTargets("doc1", pages, heads)
  test("pages first, then headings; the hrefs are valid internal links with ids", () => {
    expect(all.map((t) => t.kind)).toEqual(["page", "page", "heading"])
    expect(parseRef(all[2]!.href)).toEqual({ artifact: "doc1", page: "p1", block: "abcd1234" })
    expect(parseRef(all[1]!.href)).toEqual({ artifact: "doc1", page: "k3f9aa" })
  })
  test("filtering ignores case and accents and matches the page of a heading", () => {
    expect(filterTargets(all, "RISCOS").map((t) => t.key)).toEqual(["h:abcd1234"])
    expect(filterTargets(all, "plano").map((t) => t.key)).toEqual(["p:p1", "h:abcd1234"])
    expect(filterTargets(all, "zzz")).toEqual([])
  })
})

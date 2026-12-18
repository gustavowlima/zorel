import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test } from "vitest"
import { agoOf, linkOfRef, refKey, refOfLink, routeOfRef, sameRef, targetLabel } from "./ref-address"

afterEach(() => setLocale("en"))

test("zorel links (doc internal links) become references; a block wins over a page", () => {
  expect(refOfLink("zorel://artifact/a1")).toEqual({ artifact: "a1", mode: "live" })
  expect(refOfLink("zorel://artifact/a1#page=p2")).toEqual({ artifact: "a1", target: { kind: "page", id: "p2" }, mode: "live" })
  expect(refOfLink(" zorel://artifact/a1#page=p2&block=b123 ", "live")).toEqual({ artifact: "a1", target: { kind: "block", id: "b123" }, mode: "live" })
})

test("app routes become references, with or without the host", () => {
  expect(refOfLink("#/artifacts/a1")).toEqual({ artifact: "a1", mode: "live" })
  expect(refOfLink("http://localhost:1420/#/artifacts/a1?item=f9")).toEqual({ artifact: "a1", target: { kind: "frame", id: "f9" }, mode: "live" })
  expect(refOfLink("#/artifacts/a1?section=p1%2Fs2")?.target).toEqual({ kind: "section", id: "p1/s2" })
  expect(refOfLink("#/artifacts/a1?page=p3")?.target).toEqual({ kind: "page", id: "p3" })
})

test("anything else is not a reference", () => {
  for (const bad of ["", "hello", "https://example.com/x", "zorel://artifact/", "zorel://other/a1", "#/tasks/a1", "#/artifacts/a$1", "#/artifacts/a1?frame=bad%20id"]) expect(refOfLink(bad)).toBeNull()
})

test("the key ignores the mode; sameRef does not", () => {
  const a = { artifact: "a1", target: { kind: "page" as const, id: "p1" }, mode: "card" as const }
  expect(refKey(a)).toBe(refKey({ ...a, mode: "live" }))
  expect(refKey(a)).not.toBe(refKey({ ...a, v: 2 }))
  expect(refKey(a)).not.toBe(refKey({ ...a, origin: "https://x" }))
  expect(sameRef(a, { ...a })).toBe(true)
  expect(sameRef(a, { ...a, mode: "live" })).toBe(false)
})

test("a link made from a reference reads back as the same place", () => {
  for (const target of [undefined, { kind: "page" as const, id: "p2" }, { kind: "block" as const, id: "b123" }, { kind: "section" as const, id: "p1/s2" }, { kind: "frame" as const, id: "f9" }]) {
    const ref = { artifact: "a1", ...(target && { target }), mode: "live" as const }
    expect(refOfLink(linkOfRef(ref))).toEqual(ref)
  }
  expect(routeOfRef({ artifact: "a 1", target: { kind: "frame", id: "f" }, mode: "card" })).toBe("/artifacts/a%201?frame=f")
})

test("labels and the age follow the locale", () => {
  expect(targetLabel({ artifact: "a", mode: "card" })).toBe("Whole artifact")
  expect(targetLabel({ artifact: "a", target: { kind: "frame", id: "f" }, mode: "card" })).toBe("Frame")
  const now = Date.now()
  expect(agoOf(now - 2 * 3_600_000, now)).toBe("2 hours ago")
  expect(agoOf(now - 10_000, now)).toBe("now")
  setLocale("pt-BR")
  expect(targetLabel({ artifact: "a", mode: "card" })).toBe("Artefato inteiro")
  expect(agoOf(now - 3 * 86_400_000, now)).toBe("há 3 dias")
})

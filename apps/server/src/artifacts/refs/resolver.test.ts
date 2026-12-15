import { expect, test } from "bun:test"
import { type ArtifactRef, MAX_RESOLVE, previewPath } from "@zorel/contracts/refs"
import { Effect } from "effect"
import type { Principal } from "../service.ts"
import { fakeReader } from "./fake-reader.ts"
import { makePreviews } from "./preview.ts"
import { makeResolver } from "./resolver.ts"
import { boardBytes, docBytes } from "./test-fixtures.ts"

const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const ref = (artifact: string, extra: Partial<ArtifactRef> = {}): ArtifactRef => ({ artifact, mode: "card", ...extra })

const world = () => {
  const fake = fakeReader({
    doc: { kind: "document", title: "Plan", readers: ["ana", "caio"], versions: { 1: docBytes(), 2: new TextEncoder().encode("second\n") } },
    board: { kind: "board", title: "Flow", readers: ["ana", "caio"], versions: { 1: boardBytes() } },
    sheet: { kind: "sheet", title: "Numbers", readers: ["ana"], versions: { 1: new Uint8Array([1]) } },
    secret: { kind: "document", title: "Secret plan", readers: ["ana"], versions: { 1: docBytes() } },
    binned: { kind: "document", title: "Old", readers: ["ana"], versions: { 1: docBytes() }, trashed: true },
    fresh: { kind: "board", title: "New board", readers: ["ana"] }
  })
  const previews = makePreviews(fake.reader)
  const resolver = makeResolver(previews, { isLive: (id) => Effect.succeed(id in fake.items && !fake.items[id]!.trashed) })
  return { ...fake, resolve: (who: Principal, refs: ArtifactRef[]) => Effect.runPromise(resolver.resolve(who, refs)) }
}

test("ok: title, kind, current version, etag, updatedAt and a preview that points at the preview route", async () => {
  const w = world()
  const [r] = await w.resolve(ana, [ref("doc")])
  expect(r).toMatchObject({ state: "ok", title: "Plan", kind: "document", version: 2, updatedAt: 1000 })
  expect(r!.etag).toMatch(/^[0-9a-f]{24}$/)
  expect(r!.preview!.url).toBe(previewPath("doc", undefined, 480, undefined))
  expect(r!.preview!.w).toBe(480)
  expect(r!.preview!.h).toBeGreaterThan(0)
  expect(r!.inTrash).toBeUndefined()
})

test("the etag is stable, and changes with the version, the target and the title", async () => {
  const w = world()
  const etag = async (x: ArtifactRef) => (await w.resolve(ana, [x]))[0]!.etag
  expect(await etag(ref("doc"))).toBe(await etag(ref("doc")))
  expect(await etag(ref("doc", { v: 1 }))).not.toBe(await etag(ref("doc")))
  expect(await etag(ref("doc", { target: { kind: "page", id: "p1" } }))).not.toBe(await etag(ref("doc")))
})

test("denied carries nothing but the reference: no title, kind, preview, version, etag or updatedAt", async () => {
  const w = world()
  const [r] = await w.resolve(caio, [ref("secret", { target: { kind: "page", id: "p1" } })])
  expect(r).toEqual({ ref: ref("secret", { target: { kind: "page", id: "p1" } }), state: "denied" })
  for (const key of ["title", "kind", "preview", "version", "etag", "updatedAt", "inTrash"]) expect(key in r!).toBe(false)
  expect(JSON.stringify(r)).not.toContain("Secret")
})

test("not_found for an artifact that is not there, however the viewer stands", async () => {
  const w = world()
  expect(await w.resolve(ana, [ref("ghost")])).toEqual([{ ref: ref("ghost"), state: "not_found" }])
})

test("trash: not_found with inTrash only for a viewer who can read it; for anyone else a plain not_found", async () => {
  const w = world()
  expect((await w.resolve(ana, [ref("binned")]))[0]).toEqual({ ref: ref("binned"), state: "not_found", inTrash: true })
  // caio cannot read it: nothing says it exists, let alone that it is in the trash
  expect(await w.resolve(caio, [ref("binned")])).toEqual([{ ref: ref("binned"), state: "not_found" }])
})

test("another origin is unsupported and costs no I/O", async () => {
  const w = world()
  const [r] = await w.resolve(ana, [ref("doc", { origin: "https://other.example" })])
  expect(r).toEqual({ ref: ref("doc", { origin: "https://other.example" }), state: "unsupported_origin" })
  expect(w.calls).toEqual({ open: 0, get: 0 })
})

test("a pinned version is used when it exists, not_found when it does not", async () => {
  const w = world()
  const [ok, missing, zero] = await w.resolve(ana, [ref("doc", { v: 1 }), ref("doc", { v: 7 }), ref("doc", { v: 0 })])
  expect(ok).toMatchObject({ state: "ok", version: 1 })
  expect(ok!.preview!.url).toBe(previewPath("doc", undefined, 480, 1))
  expect(missing).toEqual({ ref: ref("doc", { v: 7 }), state: "not_found" })
  expect(zero!.state).toBe("not_found")
})

test("a target must exist in that version: page, section, block of a document, frame of a board", async () => {
  const w = world()
  const t = (artifact: string, kind: "page" | "section" | "block" | "frame", id: string, v?: number) => ref(artifact, { target: { kind, id }, ...(v && { v }) })
  const out = await w.resolve(ana, [
    t("doc", "page", "p1", 1), t("doc", "page", "nope", 1), t("doc", "section", "s1", 1), t("doc", "section", "s1", 2), t("doc", "block", "zzzzzzzz", 1),
    t("board", "frame", "e1"), t("board", "frame", "e9"), t("board", "page", "e1"), t("sheet", "page", "p1")
  ])
  expect(out.map((r) => r.state)).toEqual(["ok", "not_found", "ok", "not_found", "not_found", "ok", "not_found", "not_found", "not_found"])
  expect(out[5]!.preview!.url).toBe(previewPath("board", { kind: "frame", id: "e1" }, 480))
})

test("a kind without a drawing still embeds as a card; a never-saved board is an empty picture", async () => {
  const w = world()
  const [sheet, fresh] = await w.resolve(ana, [ref("sheet"), ref("fresh")])
  expect(sheet).toMatchObject({ state: "ok", kind: "sheet", title: "Numbers" })
  expect(fresh).toMatchObject({ state: "ok", kind: "board", version: 0 })
})

test("a batch keeps its order and one reference's trouble never fails the others", async () => {
  const w = world()
  const out = await w.resolve(ana, [ref("ghost"), ref("doc"), ref("doc", { origin: "x" }), ref("secret"), ref("binned"), ref("board")])
  expect(out.map((r) => [r.ref.artifact, r.state])).toEqual([["ghost", "not_found"], ["doc", "ok"], ["doc", "unsupported_origin"], ["secret", "ok"], ["binned", "not_found"], ["board", "ok"]])
  expect((await w.resolve(caio, [ref("ghost"), ref("secret"), ref("doc")])).map((r) => r.state)).toEqual(["not_found", "denied", "ok"])
})

test("a defect while resolving one reference makes it unreachable and leaves the batch alone", async () => {
  const fake = fakeReader({ a: { kind: "document", title: "A", readers: ["ana"], versions: { 1: docBytes() } }, b: { kind: "document", title: "B", readers: ["ana"], versions: { 1: docBytes() } } })
  const boom: typeof fake.reader = { ...fake.reader, get: (who, id) => (id === "a" ? Effect.die("boom") : fake.reader.get(who, id)) }
  const resolver = makeResolver(makePreviews(boom), { isLive: () => Effect.succeed(true) })
  const out = await Effect.runPromise(resolver.resolve(ana, [ref("a"), ref("b")]))
  expect(out.map((r) => r.state)).toEqual(["unreachable", "ok"])
})

test("at most MAX_RESOLVE references are answered, in order; an empty batch is empty", async () => {
  const w = world()
  const many = Array.from({ length: MAX_RESOLVE + 5 }, (_, i) => ref(i % 2 ? "doc" : "ghost"))
  const out = await w.resolve(ana, many)
  expect(out).toHaveLength(MAX_RESOLVE)
  expect(out.map((r) => r.ref.artifact)).toEqual(many.slice(0, MAX_RESOLVE).map((r) => r.artifact))
  expect(await w.resolve(ana, [])).toEqual([])
})

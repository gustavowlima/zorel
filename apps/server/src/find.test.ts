import { BunServices } from "@effect/platform-bun"
import { expect, test } from "bun:test"
import { MAX_FIND_FILES, MAX_FIND_MATCHES } from "@zorel/contracts"
import { Effect, Fiber, FileSystem } from "effect"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as find from "./find.ts"
import { findPattern, globsOf, previewOf } from "./find.ts"

const findIn = (...args: Parameters<typeof find.findIn>) => Effect.runPromise(Effect.provide(find.findIn(...args), BunServices.layer))

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-find-"))
  const outside = mkdtempSync(join(tmpdir(), "zorel-find-out-"))
  mkdirSync(join(root, "src", "lib"), { recursive: true })
  mkdirSync(join(root, "dist"))
  writeFileSync(join(root, "src", "a.ts"), "const Foo = 1\nfoo()\nfoobar\n")
  writeFileSync(join(root, "src", "lib", "b.ts"), "  return foo + foo\n")
  writeFileSync(join(root, "dist", "a.js"), "foo\n")
  writeFileSync(join(root, "notes.md"), "Foo is here\r\nno match\n")
  writeFileSync(join(root, "img.bin"), new Uint8Array([102, 111, 111, 0, 1]))
  writeFileSync(join(outside, "secret.txt"), "foo\n")
  symlinkSync(join(outside, "secret.txt"), join(root, "link.txt"))
  const paths = ["dist/a.js", "img.bin", "link.txt", "notes.md", "src/a.ts", "src/lib/b.ts", "../escape.txt"]
  return { root, paths }
}
const run = (o: Parameters<typeof findPattern>[0], include?: string, exclude?: string) => {
  const { root, paths } = fixture()
  return findIn(root, paths, findPattern(o), globsOf(include), globsOf(exclude))
}
const where = (r: Awaited<ReturnType<typeof findIn>>) => r.files.flatMap((f) => f.lines.map((l) => `${f.path}:${l.line}`))

test("plain text ignores case by default, skips binaries, symlinks and paths outside the folder", async () => {
  const r = await run({ text: "foo" })
  expect(where(r)).toEqual(["dist/a.js:1", "notes.md:1", "src/a.ts:1", "src/a.ts:2", "src/a.ts:3", "src/lib/b.ts:1"])
  expect(r.matches).toBe(7)
  expect(r.truncated).toBe(false)
})

test("case, whole word and regex", async () => {
  expect(where(await run({ text: "Foo", caseSensitive: true }))).toEqual(["notes.md:1", "src/a.ts:1"])
  expect(where(await run({ text: "foo", wholeWord: true }))).not.toContain("src/a.ts:3")
  expect(where(await run({ text: "fo+\\(", regex: true }))).toEqual(["src/a.ts:2"])
  expect(where(await run({ text: "a.ts" }))).toEqual([]) // the dot is literal without regex
  expect(() => findPattern({ text: "(", regex: true })).toThrow()
})

test("include and exclude globs: a bare name matches at any depth, a folder matches what it holds", async () => {
  expect(where(await run({ text: "foo" }, "*.ts"))).toEqual(["src/a.ts:1", "src/a.ts:2", "src/a.ts:3", "src/lib/b.ts:1"])
  expect(where(await run({ text: "foo" }, "src/lib"))).toEqual(["src/lib/b.ts:1"])
  expect(where(await run({ text: "foo" }, undefined, "dist, *.md"))).toEqual(["src/a.ts:1", "src/a.ts:2", "src/a.ts:3", "src/lib/b.ts:1"])
})

test("the preview drops the indent and its ranges are UTF-8 bytes", async () => {
  const r = await run({ text: "foo" }, "src/lib/**")
  expect(r.files[0]!.lines[0]).toEqual({ line: 1, offset: 2, preview: "return foo + foo", ranges: [{ start: 7, end: 10 }, { start: 13, end: 16 }] })
  const p = previewOf("é foo", [[2, 5]])
  expect(p.ranges).toEqual([{ start: 3, end: 6 }]) // é is two bytes
  const long = `${"x".repeat(500)}foo${"y".repeat(500)}`
  const cut = previewOf(long, [[500, 503]])
  expect(cut.preview.length).toBe(200)
  expect(cut.preview.slice(cut.ranges[0]!.start, cut.ranges[0]!.end)).toBe("foo")
  const emoji = previewOf(`${"😀".repeat(150)}foo`, [[300, 303]])
  expect(emoji.preview.startsWith("😀")).toBe(true) // the cut lands between pairs
  expect(/[\ud800-\udbff]$/.test(emoji.preview)).toBe(false)
})

test("caps: matches and files stop the search and say so", async () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-find-cap-"))
  writeFileSync(join(root, "many.txt"), "a ".repeat(MAX_FIND_MATCHES + 10))
  const many = await findIn(root, ["many.txt"], findPattern({ text: "a" }), [], [])
  expect(many.matches).toBe(MAX_FIND_MATCHES)
  expect(many.truncated).toBe(true)
  const paths = Array.from({ length: MAX_FIND_FILES + 5 }, (_, i) => `f${i}.txt`)
  for (const p of paths) writeFileSync(join(root, p), "a\n")
  const files = await findIn(root, paths, findPattern({ text: "a" }), [], [])
  expect(files.files.length).toBe(MAX_FIND_FILES)
  expect(files.truncated).toBe(true)
})

test("a search that is left stops; a file gone since it was listed is skipped", async () => {
  const { root, paths } = fixture()
  const reads: string[] = []
  const first = Promise.withResolvers<void>()
  const slow = Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, readFile: (p: string) => Effect.suspend(() => (reads.push(p), first.resolve(), Effect.andThen(Effect.sleep("50 millis"), fs.readFile(p)))) }))
  const fiber = Effect.runFork(find.findIn(root, paths, findPattern({ text: "foo" }), [], []).pipe(Effect.provideServiceEffect(FileSystem.FileSystem, slow), Effect.provide(BunServices.layer)))
  await first.promise
  await Effect.runPromise(Fiber.interrupt(fiber))
  await Bun.sleep(120)
  expect(reads).toHaveLength(1)

  const vanishing = Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, readFile: (p: string) => (p.endsWith("a.js") ? Effect.sync(() => rmSync(p)) : Effect.void).pipe(Effect.andThen(fs.readFile(p))) }))
  const r = await Effect.runPromise(find.findIn(root, paths, findPattern({ text: "foo" }), [], []).pipe(Effect.provideServiceEffect(FileSystem.FileSystem, vanishing), Effect.provide(BunServices.layer)))
  expect(where(r)).not.toContain("dist/a.js:1")
  expect(where(r)).toContain("src/a.ts:1")
})

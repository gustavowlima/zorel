import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FILES, updateFeed } from "./update-feed"

test("every system gets its file of that release and its signature; one missing stops the feed", async () => {
  const sigs = await mkdtemp(join(tmpdir(), "zorel-feed-"))
  for (const file of Object.values(FILES)) await writeFile(join(sigs, `${file}.sig`), `sig of ${file}\n`)
  const feed = await updateFeed("v0.8.3", sigs)
  expect(feed.version).toBe("0.8.3")
  expect(feed.platforms["darwin-aarch64"]).toEqual({
    url: "https://github.com/gustavowlima/zorel/releases/download/v0.8.3/Zorel-mac-arm64.app.tar.gz",
    signature: "sig of Zorel-mac-arm64.app.tar.gz"
  })
  await rm(join(sigs, "Zorel-linux-x64.deb.sig"))
  expect(updateFeed("v0.8.3", sigs)).rejects.toThrow()
  expect(updateFeed("main", sigs)).rejects.toThrow("not a release tag")
})

test("CI signs exactly the files the feed lists", async () => {
  const ci = await readFile(join(import.meta.dir, "../.github/workflows/ci.yml"), "utf8")
  const signed = [...ci.matchAll(/sign: "([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" "))
  expect(signed.sort()).toEqual(Object.values(FILES).sort())
})

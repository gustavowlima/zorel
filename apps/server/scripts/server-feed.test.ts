import { expect, test } from "bun:test"
import { serverFeed } from "./server-feed"

const sums = `${"a".repeat(64)}  zorel-server-linux-arm64.tar.gz\n${"b".repeat(64)}  zorel-server-linux-x64.tar.gz\n`
const image = `ghcr.io/gustavowlima/zorel@sha256:${"c".repeat(64)}`

test("the feed names each bundle by its checksum and the image by its digest; without one of them there is no feed", () => {
  expect(serverFeed("v0.9.0", sums, image)).toEqual({ version: "0.9.0", bundles: { x64: "b".repeat(64), arm64: "a".repeat(64) }, image })
  expect(() => serverFeed("v0.9.0", sums.split("\n")[0]!, image)).toThrow()
  expect(() => serverFeed("v0.9.0", sums, "ghcr.io/gustavowlima/zorel@")).toThrow() // the image job gave no digest
  expect(() => serverFeed("main", sums, image)).toThrow()
})

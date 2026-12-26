// What a server installs when an admin presses Update (apps/server/src/setup/release.ts reads it): the version, the sha256
// of each bundle and the image by its digest. CI signs what this prints.
//   bun apps/server/scripts/server-feed.ts v0.9.0 SHA256SUMS ghcr.io/gustavowlima/zorel@sha256:… > server.json
import { Schema } from "effect"
import { checksumFor } from "../src/setup/plan"
import { Release } from "../src/setup/release"

/** Anything missing or malformed throws: a server would refuse it, so it isn't published. */
export const serverFeed = (tag: string, sums: string, image: string): Release =>
  Schema.decodeUnknownSync(Release)({ version: tag.replace(/^v/, ""), bundles: Object.fromEntries(["x64", "arm64"].map((arch) => [arch, checksumFor(sums, `zorel-server-linux-${arch}.tar.gz`)])), image })

if (import.meta.main) console.log(JSON.stringify(serverFeed(Bun.argv[2] ?? "", await Bun.file(Bun.argv[3] ?? "").text(), Bun.argv[4] ?? ""), null, 2))

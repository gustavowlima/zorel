// The phone app's release (specs/021-mobile-app, "Release"): reads what `eas build --json` reports, checks that the release
// tag names the app's version, and prepares the Android package for R2: the APK under its version, its SHA-256, and the
// manifest the app's download page reads. Run by .github/workflows/mobile.yml.
//
//   bun scripts/mobile-release.ts url <build.json>
//       the Android build's address, for curl
//   bun scripts/mobile-release.ts check-tag <tag> <app.json>
//       exits 1 unless the tag is mobile-v<the app's version>
//   bun scripts/mobile-release.ts prepare <build.json> <app.json> <app.apk> <public address> <out dir>
//       writes <out>/<version>/zorel-<version>-<build>.apk, its .sha256, and <out>/releases.mobile.json

import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

export type EasBuild = { readonly platform: string; readonly buildUrl: string; readonly appVersion: string; readonly appBuildVersion: string }
export type Manifest = { readonly platform: "android"; readonly version: string; readonly buildNumber: string; readonly file: string; readonly sha256: string; readonly url: string }

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null

// `eas build --json` prints the builds it started: an array (or one build). The platform's build must have finished.
export function finishedBuild(json: unknown, platform: "android" | "ios"): EasBuild {
  const list: unknown[] = Array.isArray(json) ? json : [json]
  const build = list.find((b) => isRecord(b) && typeof b.platform === "string" && b.platform.toLowerCase() === platform)
  if (!isRecord(build)) throw new Error(`eas build printed no ${platform} build`)
  const artifacts = isRecord(build.artifacts) ? build.artifacts : {}
  const buildUrl = typeof artifacts.buildUrl === "string" ? artifacts.buildUrl : ""
  if (build.status !== "finished" || buildUrl === "") throw new Error(`the ${platform} build is ${String(build.status)}, not finished with an artifact`)
  return { platform, buildUrl, appVersion: String(build.appVersion), appBuildVersion: String(build.appBuildVersion) }
}

// The release tag of this app's version: mobile-v<version>, as in apps/mobile/app.json.
export const tagFor = (version: string) => `mobile-v${version}`

export function tagMatches(tag: string, version: string): boolean {
  return tag === tagFor(version)
}

// The R2 object key layout: mobile/<version>/<file>, and the manifest at mobile/releases.mobile.json (see the workflow).
export function manifestOf(p: { version: string; buildNumber: string; file: string; sha256: string; publicAddress: string }): Manifest {
  const base = p.publicAddress.replace(/\/+$/, "")
  return { platform: "android", version: p.version, buildNumber: p.buildNumber, file: p.file, sha256: p.sha256, url: `${base}/${p.version}/${p.file}` }
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"))
}

async function appVersionOf(appJson: string): Promise<string> {
  const app = await readJson(appJson)
  const version = isRecord(app) && isRecord(app.expo) ? app.expo.version : undefined
  if (typeof version !== "string" || version === "") throw new Error(`${appJson} has no expo.version`)
  return version
}

export async function prepare(o: { buildJson: string; appJson: string; apk: string; publicAddress: string; outDir: string }): Promise<Manifest> {
  const build = finishedBuild(await readJson(o.buildJson), "android")
  const version = await appVersionOf(o.appJson)
  const file = `zorel-${version}-${build.appBuildVersion}.apk`
  const bytes = new Uint8Array(await Bun.file(o.apk).arrayBuffer())
  const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
  const dir = join(o.outDir, version)
  await mkdir(dir, { recursive: true })
  await copyFile(o.apk, join(dir, file))
  await writeFile(join(dir, `${file}.sha256`), `${sha256}  ${file}\n`)
  const manifest = manifestOf({ version, buildNumber: build.appBuildVersion, file, sha256, publicAddress: o.publicAddress })
  await writeFile(join(o.outDir, "releases.mobile.json"), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

if (import.meta.main) {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === "url" && args[0]) {
    console.log(finishedBuild(await readJson(args[0]), "android").buildUrl)
  } else if (cmd === "check-tag" && args[0] && args[1]) {
    const version = await appVersionOf(args[1])
    if (!tagMatches(args[0], version)) {
      console.error(`the tag ${args[0]} must be ${tagFor(version)} (apps/mobile/app.json says ${version})`)
      process.exit(1)
    }
    console.log(`tag ${args[0]} names version ${version}`)
  } else if (cmd === "prepare" && args.length === 5) {
    const [buildJson, appJson, apk, publicAddress, outDir] = args as [string, string, string, string, string]
    const manifest = await prepare({ buildJson, appJson, apk, publicAddress, outDir })
    console.log(`prepared ${manifest.file} (${manifest.sha256})`)
  } else {
    console.error("usage: mobile-release.ts url <build.json> | check-tag <tag> <app.json> | prepare <build.json> <app.json> <app.apk> <public address> <out dir>")
    process.exit(2)
  }
}

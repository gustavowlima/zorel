import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { finishedBuild, manifestOf, prepare, tagMatches } from "./mobile-release.ts"

const finished = (platform: string) => ({
  id: "b1",
  platform,
  status: "finished",
  appVersion: "0.1.0",
  appBuildVersion: "7",
  artifacts: { buildUrl: `https://expo.dev/artifacts/${platform}.apk` }
})

describe("the Android build EAS reports", () => {
  test("the finished Android build is picked out of the list, whatever else it started", () => {
    const build = finishedBuild([finished("IOS"), finished("ANDROID")], "android")
    expect(build).toEqual({ platform: "android", buildUrl: "https://expo.dev/artifacts/ANDROID.apk", appVersion: "0.1.0", appBuildVersion: "7" })
  })

  test("one build, not in a list, is read as well", () => {
    expect(finishedBuild(finished("ANDROID"), "android").buildUrl).toBe("https://expo.dev/artifacts/ANDROID.apk")
  })

  test("a build that did not finish is refused, and so is one without its artifact", () => {
    expect(() => finishedBuild([{ ...finished("ANDROID"), status: "errored" }], "android")).toThrow("not finished")
    expect(() => finishedBuild([{ ...finished("ANDROID"), artifacts: {} }], "android")).toThrow("not finished")
    expect(() => finishedBuild([finished("IOS")], "android")).toThrow("no android build")
  })
})

describe("the release tag", () => {
  test("it names the app's version: mobile-v<version>, and nothing else", () => {
    expect(tagMatches("mobile-v0.1.0", "0.1.0")).toBe(true)
    expect(tagMatches("v0.1.0", "0.1.0")).toBe(false)
    expect(tagMatches("mobile-v0.2.0", "0.1.0")).toBe(false)
  })
})

describe("the manifest", () => {
  test("the address is the public base, the version, and the file", () => {
    const m = manifestOf({ version: "0.1.0", buildNumber: "7", file: "zorel-0.1.0-7.apk", sha256: "ab", publicAddress: "https://downloads.example.com/mobile/" })
    expect(m.url).toBe("https://downloads.example.com/mobile/0.1.0/zorel-0.1.0-7.apk")
    expect(m.platform).toBe("android")
  })

  test("prepare writes the APK under its version, its SHA-256, and the manifest, with the digest of the bytes it was given", async () => {
    const dir = await mkdtemp(join(tmpdir(), "zorel-mobile-release-"))
    const buildJson = join(dir, "build.json")
    const appJson = join(dir, "app.json")
    const apk = join(dir, "downloaded.apk")
    await writeFile(buildJson, JSON.stringify([finished("ANDROID")]))
    await writeFile(appJson, JSON.stringify({ expo: { version: "0.1.0" } }))
    await writeFile(apk, "abc")
    const out = join(dir, "out")
    const m = await prepare({ buildJson, appJson, apk, publicAddress: "https://downloads.example.com/mobile", outDir: out })
    // SHA-256 of "abc", the standard test vector.
    expect(m.sha256).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    expect(await readFile(join(out, "0.1.0", "zorel-0.1.0-7.apk"), "utf8")).toBe("abc")
    expect(await readFile(join(out, "0.1.0", "zorel-0.1.0-7.apk.sha256"), "utf8")).toContain("ba7816bf")
    const written = JSON.parse(await readFile(join(out, "releases.mobile.json"), "utf8"))
    expect(written.url).toBe("https://downloads.example.com/mobile/0.1.0/zorel-0.1.0-7.apk")
  })
})

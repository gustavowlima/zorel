// Where each agent CLI comes from: its official release source, the build for this system, and the hash that source
// publishes for it. A plan is read without downloading anything, so it also answers "what's the latest version".
// - Claude Code: its release bucket (the one claude.ai/install.sh reads): the latest version and the manifest's
//   SHA-256 for this system; the program then installs itself (`claude install`) and keeps itself up to date;
// - Codex: the latest GitHub release of openai/codex, whose assets carry GitHub's SHA-256 digest;
// - Antigravity (agy): Google's release manifest (the one antigravity.google/cli/install.sh reads), with a SHA-512;
// - OpenCode: the latest GitHub release of anomalyco/opencode (the one opencode.ai/install reads), SHA-256 digests.
// Gemini CLI isn't here: it ships as an npm package that needs Node.js (only unsigned macOS builds otherwise).
import { Effect, Schema } from "effect"
import type { HttpClient } from "effect/http"
import { existsSync } from "node:fs"
import { InstallFailed } from "#server/computer/desktop"
import { type DownloadFailed, fetchJson, fetchText, type Hash } from "#server/lib/download"
import { DIRS, exe } from "./path"

export type CliId = "claude" | "codex" | "antigravity" | "opencode"
export const CLI_IDS: ReadonlyArray<CliId> = ["claude", "codex", "antigravity", "opencode"]
export type Plan = { url: string; hash: Hash; kind: "tar.gz" | "zip" | "exe"; inside: string; version: string }
export type Source = {
  name: string
  bin: string
  dir: (home: string, platform: string) => string // where its installer puts it
  selfInstall?: true // the checked program puts itself in place (`<program> install`) instead of Zorel copying it
  selfUpdates?: true // it keeps itself up to date: Zorel only shows the version
  plan: (platform: string, arch: string, musl: boolean) => Effect.Effect<Plan, InstallFailed | DownloadFailed, HttpClient.HttpClient> // InstallFailed: why there's none
}

const AGY_MANIFESTS = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests"
const AGY_BUILDS = "https://storage.googleapis.com/antigravity-public/"
const OPENCODE_LATEST = "https://api.github.com/repos/anomalyco/opencode/releases/latest"
const OPENCODE_BUILDS = "https://github.com/anomalyco/opencode/releases/download/"
const CLAUDE_RELEASES = "https://downloads.claude.ai/claude-code-releases"
const CODEX_LATEST = "https://api.github.com/repos/openai/codex/releases/latest"
const CODEX_BUILDS = "https://github.com/openai/codex/releases/download/"

const isMusl = () => process.platform === "linux" && (existsSync("/lib/libc.musl-x86_64.so.1") || existsSync("/lib/libc.musl-aarch64.so.1"))

// ---------- this system's build name, per source ----------
const OS = { darwin: "darwin", linux: "linux", win32: "windows" } as Readonly<Record<string, string>>
const AMD = { x64: "amd64", arm64: "arm64" } as Readonly<Record<string, string>>
// "darwin-arm64", "linux-x64-musl", "win32-x64".
export function claudePlatform(platform: string, arch: string, musl: boolean): string | undefined {
  if (!["darwin", "linux", "win32"].includes(platform) || (arch !== "x64" && arch !== "arm64")) return undefined
  return `${platform}-${arch}${platform === "linux" && musl ? "-musl" : ""}`
}
// "codex-aarch64-apple-darwin.tar.gz", "codex-x86_64-unknown-linux-musl.tar.gz" (static, any Linux), "codex-x86_64-pc-windows-msvc.exe.zip".
export function codexAsset(platform: string, arch: string): string | undefined {
  const cpu = ({ x64: "x86_64", arm64: "aarch64" } as Readonly<Record<string, string>>)[arch]
  const os = ({ darwin: "apple-darwin", linux: "unknown-linux-musl", win32: "pc-windows-msvc" } as Readonly<Record<string, string>>)[platform]
  if (!cpu || !os) return undefined
  return platform === "win32" ? `codex-${cpu}-${os}.exe.zip` : `codex-${cpu}-${os}.tar.gz`
}
// "darwin_arm64", "linux_amd64_musl", "windows_amd64".
export function agyPlatform(platform: string, arch: string, musl: boolean): string | undefined {
  const os = OS[platform]
  const a = AMD[arch]
  return os && a ? `${os}_${a}${os === "linux" && musl ? "_musl" : ""}` : undefined
}
// "opencode-darwin-arm64.zip", "opencode-linux-x64-musl.tar.gz", "opencode-windows-x64.zip".
export function opencodeAsset(platform: string, arch: string, musl: boolean): string | undefined {
  const os = OS[platform]
  if (!os || (arch !== "x64" && arch !== "arm64")) return undefined
  return `opencode-${os}-${arch}${os === "linux" && musl ? "-musl" : ""}${os === "linux" ? ".tar.gz" : ".zip"}`
}

// ---------- reading a source ----------
const none = (message: string) => new InstallFailed({ message })
const maybe = Schema.optional(Schema.Unknown) // what a source sends is checked field by field, with its own words
const Release = Schema.Struct({ tag_name: maybe, assets: Schema.optional(Schema.Array(Schema.Struct({ name: maybe, browser_download_url: maybe, digest: maybe }))) })
const ClaudeManifest = Schema.Struct({ platforms: Schema.optional(Schema.Record(Schema.String, Schema.Struct({ binary: maybe, checksum: maybe }))) })
const AgyManifest = Schema.Struct({ version: maybe, url: maybe, sha512: maybe })

// One asset of a GitHub release, with the SHA-256 digest GitHub publishes for it.
const githubAsset = Effect.fnUntraced(function* (latest: string, builds: string, file: string, name: string) {
  const rel = yield* fetchJson(latest, Release)
  const asset = rel.assets?.find((a) => a.name === file)
  const digest = typeof asset?.digest === "string" ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1] : undefined
  const url = asset?.browser_download_url
  if (typeof url !== "string" || !digest) return yield* none(`${name}'s latest release has no checked build for this system.`)
  if (!url.startsWith(builds)) return yield* none(`${name}'s release pointed somewhere unexpected, so nothing was downloaded.`)
  return { url, hash: { algo: "sha256", hex: digest.toLowerCase() } as const, version: String(rel.tag_name ?? "").replace(/^(rust-)?v/, "") }
})

export const SOURCES: Readonly<Record<CliId, Source>> = {
  claude: {
    name: "Claude Code",
    bin: "claude",
    dir: DIRS.local,
    selfInstall: true,
    selfUpdates: true,
    plan: Effect.fnUntraced(function* (platform, arch, musl) {
      const name = claudePlatform(platform, arch, musl)
      if (!name) return yield* none(`Claude Code isn't available for ${platform} on ${arch}.`)
      const version = (yield* Effect.orElseSucceed(fetchText(`${CLAUDE_RELEASES}/latest`), () => "")).trim()
      if (!/^\d+\.\d+\.\d+$/.test(version)) return yield* none("Claude Code's latest version couldn't be read.")
      const m = yield* fetchJson(`${CLAUDE_RELEASES}/${version}/manifest.json`, ClaudeManifest)
      const entry = m.platforms?.[name]
      const binary = entry?.binary === "claude" || entry?.binary === "claude.exe" ? entry.binary : undefined
      if (!binary || typeof entry?.checksum !== "string" || !/^[0-9a-f]{64}$/i.test(entry.checksum)) return yield* none("Claude Code's release manifest has no checked build for this system.")
      return { url: `${CLAUDE_RELEASES}/${version}/${name}/${binary}`, hash: { algo: "sha256", hex: entry.checksum.toLowerCase() }, kind: "exe", inside: binary, version }
    })
  },
  codex: {
    name: "Codex",
    bin: "codex",
    dir: DIRS.local,
    plan: Effect.fnUntraced(function* (platform, arch) {
      const file = codexAsset(platform, arch)
      if (!file) return yield* none(`Codex isn't available for ${platform} on ${arch}.`)
      const a = yield* githubAsset(CODEX_LATEST, CODEX_BUILDS, file, "Codex")
      return { ...a, kind: platform === "win32" ? "zip" : "tar.gz", inside: file.replace(/\.(tar\.gz|zip)$/, "") }
    })
  },
  antigravity: {
    name: "Antigravity",
    bin: "agy",
    dir: DIRS.agy,
    plan: Effect.fnUntraced(function* (platform, arch, musl) {
      const name = agyPlatform(platform, arch, musl)
      if (!name) return yield* none(`Antigravity isn't available for ${platform} on ${arch}.`)
      const m = yield* fetchJson(`${AGY_MANIFESTS}/${name}.json`, AgyManifest)
      if (typeof m.url !== "string" || typeof m.sha512 !== "string" || !/^[0-9a-f]{128}$/i.test(m.sha512)) return yield* none("Antigravity's release manifest couldn't be read.")
      if (!m.url.startsWith(AGY_BUILDS)) return yield* none("Antigravity's release manifest pointed somewhere unexpected, so nothing was downloaded.")
      return { url: m.url, hash: { algo: "sha512", hex: m.sha512.toLowerCase() }, kind: m.url.endsWith(".tar.gz") ? "tar.gz" : "exe", inside: "antigravity", version: String(m.version ?? "") }
    })
  },
  opencode: {
    name: "OpenCode",
    bin: "opencode",
    dir: DIRS.opencode,
    plan: Effect.fnUntraced(function* (platform, arch, musl) {
      const file = opencodeAsset(platform, arch, musl)
      if (!file) return yield* none(`OpenCode isn't available for ${platform} on ${arch}.`)
      const a = yield* githubAsset(OPENCODE_LATEST, OPENCODE_BUILDS, file, "OpenCode")
      return { ...a, kind: file.endsWith(".zip") ? "zip" : "tar.gz", inside: exe("opencode", platform) }
    })
  }
}

export const planFor = (id: CliId) => SOURCES[id].plan(process.platform, process.arch, isMusl())

export const cliName = (id: CliId) => SOURCES[id].name

// agent-desktop (vercel-labs/agent-desktop, Apache-2.0): reads and operates desktop apps through the OS
// accessibility tree. Optional (spec 008): the person installs it from the app; Zorel downloads the official
// release for this OS and processor, checks it against the release's checksums.txt and keeps it in its data
// folder. No Node.js, no terminal. Pinned: a new version comes with a Zorel update, never unseen.
import { Data, type Duration, Effect, FileSystem, PlatformError } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { runToEnd } from "#server/lib/command"
import { fetchBytes, fetchText, matches, unpack } from "#server/lib/download"
import { checksumFor } from "#server/setup/plan"

export const AGENT_DESKTOP_VERSION = "1.2.0"
// The release's build for each OS-processor pair.
const TARGETS: Readonly<Record<string, string>> = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "win32-arm64": "aarch64-pc-windows-msvc",
  "win32-x64": "x86_64-pc-windows-msvc",
  "linux-arm64": "aarch64-unknown-linux-gnu",
  "linux-x64": "x86_64-unknown-linux-gnu"
}
// The official builds' SHA-256 (the release's checksums.txt, read when the version was pinned): a file swapped in the
// release later is refused. A test release (ZOREL_AGENT_DESKTOP_RELEASES) brings its own checksums.txt.
const PINNED: Readonly<Record<string, string>> = {
  "aarch64-apple-darwin": "219813428bb1ad8decae172faed05c5964a2415170df402e2786ccfa6452ba82",
  "x86_64-apple-darwin": "d9dc50226f28d7fc86a2f5b0945f0c206dff6c31e418907749f493b6f9e773e6",
  "aarch64-pc-windows-msvc": "d6d8643310c2c13eace2261444d9e4c0d16ca09581f38500983104903604caa6",
  "x86_64-pc-windows-msvc": "a4199f741a441cedd349bf56c5eba01783b1261258b498efeb7ec9945220c3e8",
  "aarch64-unknown-linux-gnu": "68e8ebbb4f80e44485d2f1cf972943a38ee43108e2e0ce56bdfa641fd1599f68",
  "x86_64-unknown-linux-gnu": "591ae7f4a38479dc045df97e27447c0c8b530441730ab6b990e27c813162af44"
}
const OFFICIAL = "https://github.com/vercel-labs/agent-desktop/releases/download"
const releases = () => process.env.ZOREL_AGENT_DESKTOP_RELEASES ?? OFFICIAL // tests: a fake
const exe = (platform = process.platform) => (platform === "win32" ? "agent-desktop.exe" : "agent-desktop")

export const targetOf = (platform: string = process.platform, arch: string = process.arch) => TARGETS[`${platform}-${arch}`]
export const archiveOf = (target: string, version = AGENT_DESKTOP_VERSION) => `agent-desktop-v${version}-${target}.tar.gz`
const desktopDir = (dataDir: string) => join(dataDir, "tools", "agent-desktop", AGENT_DESKTOP_VERSION)
export const desktopBin = (dataDir: string): string | undefined => {
  const p = join(desktopDir(dataDir), exe())
  return existsSync(p) ? p : undefined
}

/** Why an install didn't happen, in words for the person. */
export class InstallFailed extends Data.TaggedError("InstallFailed")<{ readonly message: string }> {}

/** Downloads, checks and unpacks this system's build. Its version. */
export const installDesktop = Effect.fn("desktop.install")(
  function* (dataDir: string) {
    const fs = yield* FileSystem.FileSystem
    const target = targetOf()
    if (!target) return yield* new InstallFailed({ message: `agent-desktop isn't available for ${process.platform} on ${process.arch}.` })
    const file = archiveOf(target)
    const base = `${releases()}/v${AGENT_DESKTOP_VERSION}`
    const pinned = releases() === OFFICIAL ? PINNED[target] : undefined
    const [archive, want] = yield* Effect.all([fetchBytes(`${base}/${file}`, "2 minutes"), pinned ? Effect.succeed(pinned) : Effect.map(fetchText(`${base}/checksums.txt`), (sums) => checksumFor(sums, file))], { concurrency: 2 })
    if (!want || !matches(archive, { algo: "sha256", hex: want })) return yield* new InstallFailed({ message: "The download didn't match the release's checksum, so it wasn't installed." })
    const work = yield* fs.makeTempDirectoryScoped({ directory: dataDir, prefix: "tools-" })
    const into = join(work, "out")
    yield* fs.makeDirectory(into)
    yield* unpack(archive, into)
    if (!(yield* fs.exists(join(into, exe())))) return yield* new InstallFailed({ message: "The release didn't hold the agent-desktop program." })
    if (process.platform !== "win32") yield* fs.chmod(join(into, exe()), 0o755)
    const dir = desktopDir(dataDir)
    // The binary and its helper stay side by side, as agent-desktop needs.
    yield* Effect.uninterruptible(fs.remove(dir, { recursive: true, force: true }).pipe(Effect.andThen(fs.makeDirectory(join(dir, ".."), { recursive: true })), Effect.andThen(fs.rename(into, dir))))
    return AGENT_DESKTOP_VERSION
  },
  Effect.scoped,
  Effect.mapError((e) => (e._tag === "InstallFailed" ? e : new InstallFailed({ message: inUse(e) ? "agent-desktop is running, so it couldn't be replaced. Let the agents finish, then try again." : `Couldn't install agent-desktop: ${e.message}` })))
)

/** A running program's file, which can't be replaced: say what to do rather than the system's error (Windows answers that it isn't permitted). */
export const inUse = (e: { readonly _tag: string; readonly message: string }) =>
  e instanceof PlatformError.PlatformError && (e.reason._tag === "Busy" || (process.platform === "win32" && e.reason._tag === "PermissionDenied"))

// agent-desktop prints one JSON envelope per command.
export type Envelope = {
  ok: boolean
  data?: Record<string, unknown>
  error?: { code?: string; message?: string; suggestion?: string; disposition?: { retry?: string }; recovery?: { retry_after_ms?: number } }
}
export type Cli = (args: ReadonlyArray<string>, limit?: Duration.Input) => Effect.Effect<Envelope, never, ChildProcessSpawner.ChildProcessSpawner>

export const desktopCli =
  (dataDir: string): Cli =>
  (args, limit = "45 seconds") => {
    const bin = desktopBin(dataDir)
    if (!bin) return Effect.succeed({ ok: false, error: { code: "NOT_INSTALLED", message: "agent-desktop isn't installed." } })
    const bad = (message: string): Envelope => ({ ok: false, error: { code: "BAD_OUTPUT", message: message.trim().slice(0, 300) || "no answer" } })
    return runToEnd(ChildProcess.make(bin, args, { stdin: "ignore", forceKillAfter: "1 second" })).pipe(
      Effect.timeout(limit),
      Effect.flatMap(({ out, err }) => Effect.try({ try: () => JSON.parse(out) as Envelope, catch: () => ({ message: err || out }) })),
      Effect.catch((e) => Effect.succeed(bad(e.message)))
    )
  }

export interface DesktopStatus {
  readonly supported: boolean
  readonly installed: boolean
  readonly version: string
  readonly accessibility: string | null // macOS: granted | denied | unknown
  readonly suggestion: string | null
}
export const desktopStatus = Effect.fn("desktop.status")(function* (dataDir: string, cli: Cli = desktopCli(dataDir)): Effect.fn.Return<DesktopStatus, never, ChildProcessSpawner.ChildProcessSpawner> {
  const base = { supported: !!targetOf(), version: AGENT_DESKTOP_VERSION, accessibility: null, suggestion: null }
  if (!desktopBin(dataDir)) return { ...base, installed: false }
  const s = yield* cli(["status"], "15 seconds")
  const ax = (s.data?.permissions as { accessibility?: { state?: string; suggestion?: string } } | undefined)?.accessibility
  return { ...base, installed: true, accessibility: ax?.state ?? null, suggestion: ax?.state === "granted" ? null : (ax?.suggestion ?? null) }
})

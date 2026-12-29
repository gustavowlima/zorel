// Installing or updating an agent CLI from its source (sources.ts): download, check the published hash, unpack, then
// put it where its official installer would. The new program is copied next to the old one and must answer
// `--version` there before one rename puts it in place (atomic on POSIX; on Windows a running program refuses the
// rename and stays). Claude Code installs itself instead.
import { Cache, Effect, Exit, FileSystem } from "effect"
import { HttpClient } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { dirname, join } from "node:path"
import { runToEnd } from "#server/lib/command"
import { InstallFailed, inUse } from "#server/computer/desktop"
import { DownloadFailed, fetchBytes, matches, unpack } from "#server/lib/download"
import { sharedRun } from "#server/lib/scoped-run"
import { addCliDirsToPath, exe, home } from "./path"
import { CLI_IDS, type CliId, planFor, SOURCES } from "./sources"
import { cliState, latestOf, versionAt } from "./versions"

const failed = (message: string) => new InstallFailed({ message })

// A zip (OpenCode and Codex on Windows, OpenCode on macOS): the system tar (bsdtar) reads it; Bun.Archive reads tar.gz only.
const unzip = Effect.fnUntraced(function* (archive: Uint8Array, into: string) {
  const fs = yield* FileSystem.FileSystem
  const file = join(dirname(into), "download.zip")
  yield* fs.writeFile(file, archive)
  const { code, err } = yield* runToEnd(ChildProcess.make("tar", ["-xf", file, "-C", into], { stdin: "ignore" }))
  if (code !== 0) return yield* new DownloadFailed({ message: err.trim() || "tar couldn't read the zip" })
})

// The checked download, unpacked: the program's path inside `work`.
const fetchChecked = Effect.fnUntraced(function* (id: CliId, work: string, onShare: (share: number) => void) {
  const fs = yield* FileSystem.FileSystem
  const source = SOURCES[id]
  const plan = yield* planFor(id)
  const bytes = yield* fetchBytes(plan.url, "15 minutes", onShare)
  if (!matches(bytes, plan.hash)) return yield* failed(`The download didn't match ${source.name}'s published checksum, so it wasn't installed.`)
  const into = join(work, "out")
  yield* fs.makeDirectory(into)
  const program = join(into, plan.kind === "exe" ? exe(source.bin) : plan.inside)
  const PUT = { exe: () => fs.writeFile(program, bytes), zip: () => unzip(bytes, into), "tar.gz": () => unpack(bytes, into) }
  yield* PUT[plan.kind]()
  if (!(yield* fs.exists(program))) return yield* failed(`The ${source.name} release didn't hold its program.`)
  if (process.platform !== "win32") yield* fs.chmod(program, 0o755)
  if (process.platform === "darwin") yield* Effect.ignore(runToEnd(ChildProcess.make("xattr", ["-d", "com.apple.quarantine", program], { stdin: "ignore" }))) // as the official installers do
  return { program, version: plan.version }
})

/**
 * Puts the new program in place: a copy beside the old one (the temp folder may be on another disk, or noexec), checked
 * to start, then one rename over it. A copy that doesn't start is dropped and the old one never moved.
 */
export const swapIn = Effect.fnUntraced(function* (program: string, dest: string) {
  const fs = yield* FileSystem.FileSystem
  const staged = `${dest}.zorel-new`
  return yield* Effect.gen(function* () {
    yield* fs.copyFile(program, staged)
    if (process.platform !== "win32") yield* fs.chmod(staged, 0o755)
    if (!(yield* versionAt(staged, "1 minute"))) return false // macOS checks a new program the first time it starts: seconds, for a big one
    yield* fs.rename(staged, dest)
    return true
  }).pipe(Effect.ensuring(Effect.ignore(fs.remove(staged, { force: true })))) // gone already when it took the old one's place
})

const install = Effect.fn("cli.install")(
  function* (id: CliId, latest: string | undefined, onShare: (share: number) => void) {
    const fs = yield* FileSystem.FileSystem
    const source = SOURCES[id]
    // Only what Zorel keeps: a copy that comes first on the PATH from elsewhere (Homebrew, npm) is updated where it came
    // from, and one already current has nothing to do (an install there would never run, or would run for nothing).
    const state = yield* cliState(id, latest)
    if (state.keeper === "you") return yield* failed(`${source.name} here comes from somewhere else (${state.version ?? "?"}): update it where you installed it.`)
    if (state.version && state.version !== "?" && !state.behind) return state.version
    const got = yield* fetchChecked(id, yield* fs.makeTempDirectoryScoped({ prefix: `zorel-${id}-` }), onShare)
    onShare(1)
    if (source.selfInstall) {
      // Claude Code puts itself in place (its versions folder and the launcher), as its own installer runs it.
      const { code, err } = yield* runToEnd(ChildProcess.make(got.program, ["install"], { stdin: "ignore", env: { HOME: home() }, extendEnv: true }))
      if (code !== 0) return yield* failed(`${source.name}'s own install step failed: ${err.trim().split("\n").at(-1) || "no reason given"}`)
    } else {
      const dir = source.dir(home(), process.platform)
      yield* fs.makeDirectory(dir, { recursive: true })
      if (!(yield* swapIn(got.program, join(dir, exe(source.bin))))) return yield* failed(`The new ${source.name} didn't start, so the one you had stays.`)
    }
    addCliDirsToPath()
    return got.version
  },
  Effect.scoped,
  (work, id) => Effect.mapError(work, (e) => (e._tag === "InstallFailed" ? e : failed(inUse(e) ? `${SOURCES[id].name} is running, so it couldn't be replaced. Let the agents finish, then try again.` : `Couldn't install ${SOURCES[id].name}: ${e.message}`)))
)

/** The agent CLIs of this computer: which versions run against the latest, and installing them. */
export const makeClis = Effect.gen(function* () {
  // The latest version each source offers: kept 6 hours, a miss only 10 minutes. Checks that come while one is out wait for it.
  const latest = yield* Cache.makeWith(latestOf, { capacity: CLI_IDS.length, timeToLive: (read) => (Exit.isSuccess(read) && read.value ? "6 hours" : "10 minutes") })
  const shares = new Map<CliId, number>()
  const installOne = yield* sharedRun((id: CliId) =>
    Effect.suspend(() => {
      const onShare = (share: number) => void shares.set(id, share)
      onShare(0)
      return Effect.flatMap(Cache.get(latest, id), (last) => install(id, last, onShare))
    }).pipe(Effect.ensuring(Effect.sync(() => shares.delete(id))))
  )
  const platform = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | HttpClient.HttpClient>()
  return {
    /** `fresh`: reads the latest versions again now. */
    states: (fresh: boolean) =>
      Effect.forEach(
        CLI_IDS,
        (id) => Effect.flatMap(fresh ? Cache.refresh(latest, id) : Cache.get(latest, id), (last) => cliState(id, last)),
        { concurrency: "unbounded" }
      ).pipe(Effect.provide(platform)),
    /** How much of each install under way has been downloaded, 0 to 1 (1: being checked and put in place). */
    installing: Effect.sync(() => Object.fromEntries(shares)),
    /** The version it has now. */
    install: (id: CliId) => Effect.provide(installOne(id), platform)
  } as const
})

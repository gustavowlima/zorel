// Which version of each agent CLI runs here, the latest one its source offers, and who keeps it up to date:
// - "self": the CLI updates itself (Claude Code): Zorel only shows the version;
// - "zorel": it lives where the official installer puts it (cliDirs), so Zorel updates it from the same source;
// - "you": another copy comes first on the PATH (Homebrew, npm): it's the person's, updated where it came from. Zorel
//   never runs another tool's updater.
// The latest versions are read without downloading anything; install.ts remembers them.
import { type Duration, Effect } from "effect"
import { ChildProcess } from "effect/process"
import { dirname } from "node:path"
import { runToEnd } from "../command.ts"
import { cliDirs, which } from "./path.ts"
import { type CliId, planFor, SOURCES } from "./sources.ts"

// The first x.y.z in a text ("codex-cli 0.167.1", "2.1.322 (Claude Code)", "v1.4.0").
export const versionOf = (text: string): string | undefined => /\d+\.\d+\.\d+/.exec(text)?.[0]

/** The version a program reports (undefined when it doesn't start, fails or takes over `limit`). */
export const versionAt = (path: string, limit: Duration.Input = "5 seconds") =>
  runToEnd(ChildProcess.make(path, ["--version"], { stdin: "ignore", forceKillAfter: "1 second" })).pipe(
    Effect.timeout(limit),
    Effect.map(({ code, out }) => (code === 0 ? versionOf(out) : undefined)),
    Effect.catch((e) => Effect.as(Effect.logWarning(`cli: ${path} --version failed`, e.message), undefined)) // not runnable (permissions, a broken link): shown as "?"
  )

/** The latest version a source offers (undefined when it couldn't be read, or has no build for this system). */
export const latestOf = (id: CliId) =>
  planFor(id).pipe(
    Effect.map((plan) => versionOf(plan.version)),
    Effect.catchTag("InstallFailed", () => Effect.succeed(undefined)),
    Effect.catch((e) => Effect.as(Effect.logWarning(`cli: couldn't read the latest ${id}`, e.message), undefined))
  )

export type CliState = {
  id: CliId
  name: string
  version: string | null // what runs here (null: not installed)
  latest: string | null // what its source offers (null: couldn't be read)
  keeper: "self" | "zorel" | "you"
  behind: boolean // a newer version is out
  update: boolean // and Zorel can bring it there (its keeper is Zorel)
}

/** What runs here against `last`, the latest its source offers. */
export const cliState = Effect.fnUntraced(function* (id: CliId, last: string | undefined) {
  const source = SOURCES[id]
  const path = which(source.bin)
  const now = path ? { path, version: yield* versionAt(path) } : undefined
  const ours = !!now && cliDirs().includes(dirname(now.path))
  const keeper = source.selfUpdates ? "self" : !now || ours ? "zorel" : "you"
  const behind = !!now?.version && !!last && Bun.semver.order(last, now.version) === 1
  return {
    id,
    name: source.name,
    version: now ? (now.version ?? "?") : null,
    latest: last ?? null,
    keeper,
    behind,
    update: keeper === "zorel" && behind
  } satisfies CliState
})

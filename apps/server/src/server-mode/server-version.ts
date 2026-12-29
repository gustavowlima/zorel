// Which version a hosted server runs and whether a newer one was released, for the notice an admin sees, and how its
// update goes. Replacing the program takes root, which Zorel doesn't have: it asks the machine's own service
// (setup/auto.ts) with an empty file, and reads what that service says. Without the service, the notice gives the setup
// wizard's command. ZOREL_VERSION is set when
// a release is built (the bundle's compile, the image's ENV); a server run from the code has none, and no notice.
import { ServerUpdate, type ServerVersion } from "@zorel/contracts"
import { Duration, Effect, Fiber, FileSystem, Option, Schema } from "effect"
import { join } from "node:path"
import { versionOf } from "#server/cli/versions"
import { REPO, REQUEST } from "#server/setup/plan"

const NONE: ServerVersion = { current: null, latest: null, behind: false }

// The published release's page redirects to its tag: no API, so no hourly limit. A pre-release is never "latest".
const readLatest = (get: typeof fetch) =>
  Effect.tryPromise((signal) => get(`https://github.com/${REPO}/releases/latest`, { redirect: "manual", signal })).pipe(
    Effect.timeout("10 seconds"),
    Effect.map((res) => versionOf(/\/releases\/tag\/(\S+)$/.exec(res.headers.get("location") ?? "")?.[1] ?? "") ?? null),
    Effect.catch((e) => Effect.as(Effect.logWarning("couldn't read the latest Zorel release", e), null))
  )

export const compare = (current: string, latest: string | null): ServerVersion => ({ current, latest, behind: latest !== null && Bun.semver.order(latest, current) > 0 })

/** The check, made once and asked as often as needed: the release page is read at most every six hours. */
export const serverVersion = (get: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Effect.Effect<Effect.Effect<ServerVersion>> => {
  const current = versionOf(process.env.ZOREL_VERSION ?? env.ZOREL_VERSION ?? "") // read by its full name: the build writes the value in its place
  if (!current || env.ZOREL_SERVER !== "1") return Effect.succeed(Effect.succeed(NONE)) // the desktop app updates itself
  return Effect.map(Effect.cachedWithTTL(readLatest(get), Duration.hours(6)), (latest) => Effect.map(latest, (v) => compare(current, v)))
}

const decodeStatus = Schema.decodeUnknownOption(Schema.fromJsonString(ServerUpdate))
const TAKEN_MS = 60_000 // the service takes a request in a second or two
const LONGEST_MS = 65 * 60_000 // it gives up by itself after an hour (updateUnitFile)
const underWay = (u: ServerUpdate) => u.state === "downloading" || u.state === "installing"

/** How this server's update goes, from what its service wrote in `dir` and the request still waiting in `dataDir`; undefined where there is no such service. */
export const serverUpdate = Effect.fn("server.update")(function* (dataDir: string, dir = process.env.ZOREL_UPDATE_DIR) {
  if (!dir) return undefined
  const fs = yield* FileSystem.FileSystem
  const told = Option.flatMap(yield* Effect.option(fs.readFileString(join(dir, "status.json"))), decodeStatus)
  if (Option.isNone(told)) return undefined
  const now = Date.now()
  const asked = yield* Effect.option(fs.stat(join(dataDir, REQUEST)))
  if (Option.isSome(asked)) {
    const at = Option.match(asked.value.mtime, { onNone: () => now, onSome: (d) => d.getTime() })
    const taken = now - at < TAKEN_MS
    return { state: taken ? "downloading" : "failed", version: null, reason: taken ? null : "the update service didn't answer: systemctl status zorel-update.path", at } satisfies ServerUpdate
  }
  if (underWay(told.value) && now - told.value.at > LONGEST_MS) return { ...told.value, state: "failed", reason: "the update service stopped: journalctl -u zorel-update" } satisfies ServerUpdate
  return told.value
})

/** Asks for the update: an empty file, so whoever else could write it says nothing more than "update". One under way is not asked again. */
export const askForUpdate = Effect.fn("server.askForUpdate")(function* (dataDir: string, dir = process.env.ZOREL_UPDATE_DIR) {
  const now = yield* serverUpdate(dataDir, dir)
  if (!now || underWay(now)) return false
  yield* (yield* FileSystem.FileSystem).writeFileString(join(dataDir, REQUEST), "").pipe(Effect.orDie)
  return true
})

/**
 * An update that waits while `busy` (calls being recorded, notes being written), then runs `ask`. Kept in memory: a
 * restart meanwhile has cut those calls anyway, and nothing updates by surprise later.
 */
export const makeUpdateLater = Effect.fnUntraced(function* (busy: () => boolean, ask: Effect.Effect<unknown>) {
  const scope = yield* Effect.scope
  let waiting: Fiber.Fiber<unknown> | undefined
  return {
    waiting: () => waiting !== undefined,
    start: Effect.gen(function* () {
      if (waiting) return
      waiting = yield* Effect.forkIn(Effect.gen(function* () {
        while (busy()) yield* Effect.sleep("2 seconds")
        waiting = undefined
        yield* ask
      }), scope)
    }),
    cancel: Effect.suspend(() => {
      const fiber = waiting
      waiting = undefined
      return fiber ? Fiber.interrupt(fiber) : Effect.void
    })
  }
})

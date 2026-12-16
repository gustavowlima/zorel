// Which version a hosted server runs and whether a newer one was released, for the notice an admin sees. Zorel never
// updates a server by itself (that takes root): the notice gives the setup wizard's command. ZOREL_VERSION is set when
// a release is built (the bundle's compile, the image's ENV); a server run from the code has none, and no notice.
import type { ServerVersion } from "@zorel/contracts"
import { Duration, Effect } from "effect"
import { versionOf } from "./cli/versions.ts"
import { REPO } from "./setup/plan.ts"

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

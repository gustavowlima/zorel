// Which version a hosted server runs and whether a newer one was released, for the notice an admin sees. Zorel never
// updates a server by itself (that takes root): the notice gives the setup wizard's command. ZOREL_VERSION is set when
// a release is built (the bundle's compile, the image's ENV); a server run from the code has none, and no notice.
import type { ServerVersion } from "@zorel/contracts"
import { versionOf } from "./cli/versions.ts"
import { REPO } from "./setup/plan.ts"

const TTL_MS = 6 * 60 * 60 * 1000
const MISS_MS = 10 * 60 * 1000
let seen: { until: number; version: Promise<string | undefined> } | undefined

// The published release's page redirects to its tag: no API, so no hourly limit. A pre-release is never "latest".
async function readLatest(get: typeof fetch): Promise<string | undefined> {
  try {
    const res = await get(`https://github.com/${REPO}/releases/latest`, { redirect: "manual", signal: AbortSignal.timeout(10_000) })
    return versionOf(/\/releases\/tag\/(\S+)$/.exec(res.headers.get("location") ?? "")?.[1] ?? "")
  } catch (e) {
    console.warn("[version] couldn't read the latest release", e)
    return undefined
  }
}

export const compare = (current: string | undefined, latest: string | undefined): ServerVersion => ({
  current: current ?? null,
  latest: latest ?? null,
  behind: !!current && !!latest && Bun.semver.order(latest, current) > 0
})

export async function serverVersion(get: typeof fetch = fetch, current = versionOf(process.env.ZOREL_VERSION ?? "")): Promise<ServerVersion> {
  if (!current || process.env.ZOREL_SERVER !== "1") return compare(undefined, undefined) // the desktop app updates itself
  if (!seen || Date.now() > seen.until) {
    const read = { until: Date.now() + TTL_MS, version: readLatest(get) }
    seen = read
    void read.version.then((v) => {
      if (!v) read.until = Date.now() + MISS_MS
    })
  }
  return compare(current, await seen.version)
}

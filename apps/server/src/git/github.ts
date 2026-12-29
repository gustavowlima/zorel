// git and gh on a team server, signed in as the person who asks. A server has no keys of its own, so a clone, a push or
// a pull request uses the GitHub that person connected in Settings › Connectors: theirs alone, never a teammate's. The
// key goes in the command's environment, for github.com only: never in its arguments, the project's config or an agent's
// shell. On a person's own computer nothing changes: their git and gh are already signed in.
import { GitFailed, type GitHubRepositories } from "@zorel/contracts"
import { Clock, Effect } from "effect"
import { Actor } from "#server/access/access"
import { reasonOf } from "#server/lib/command"
import { Connections } from "#server/connectors/connections"
import { ghRepo } from "./git-run"
import { hasOwnEnv, mcpEnv, Secrets } from "#server/secrets"

const CONNECTOR = "https://api.githubcopilot.com/"
const CHOSEN_MS = 10 * 60_000

// How far a key reaches a repository, from GitHub's answer about it: 2 when it may push, 1 when it only reads.
const reachOf = (answer: unknown) => ((answer as { permissions?: { push?: unknown } } | null)?.permissions?.push === true ? 2 : 1)

/** What signs git (https://github.com only) and gh in with this key. */
export const signedIn = (key: string): Record<string, string> => ({
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
  GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${key}`).toString("base64")}`,
  GH_TOKEN: key
})

/** Why GitHub refused, from what git or gh printed; undefined when it is something else (git's own words are shown then). */
export function refusal(said: string, connected: boolean): GitFailed["reason"] {
  if (/could not read (Username|Password) for 'https:\/\/([^/@']*@)?github\.com|gh auth login|Bad credentials/.test(said)) return connected ? "github_key" : "github_connect"
  if (!connected) return undefined // the server's own login, set up by who runs it
  return /github\.com\/\S*' not found|github\.com\/\S*': The requested URL returned error: 403|not accessible by personal access token/.test(said) ? "github_access" : undefined
}

const ask = (key: string, path: string) =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(res.status === 401 ? "Bad credentials" : `GitHub answered ${res.status}`)
      return (await res.json()) as unknown
    },
    catch: (e) => new GitFailed({ message: reasonOf(e) })
  })

/** GitHub's answer as the list a new project picks from. */
export const repositoriesOf = (answer: unknown): GitHubRepositories["repositories"] =>
  (Array.isArray(answer) ? answer : []).flatMap((r: { full_name?: unknown; clone_url?: unknown; private?: unknown }) =>
    typeof r?.full_name === "string" && typeof r.clone_url === "string" ? [{ name: r.full_name, url: r.clone_url, private: r.private === true }] : []
  )

// Who the clone's commits are by, the agents' too: the person's GitHub account, with the address GitHub gives to keep
// theirs private. Not found out: the clone goes on, with whatever name git has on the server.
const author = (key: string) =>
  Effect.map(ask(key, "/user"), authorOf).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("clone: who commits wasn't found out", e.message), [])))
export function authorOf(user: unknown): string[] {
  const { id, login, name } = user as { id?: unknown; login?: unknown; name?: unknown }
  if (typeof id !== "number" || typeof login !== "string") return []
  return ["-c", `user.name=${typeof name === "string" && name.trim() ? name.trim() : login}`, "-c", `user.email=${id}+${login}@users.noreply.github.com`]
}

export const makeGitHub = Effect.gen(function* () {
  const connections = yield* Connections
  const secrets = yield* Secrets
  // The requesting person's own keys, one for each GitHub account they connected; none on their own computer.
  const keysOf = Effect.fnUntraced(function* (projectId: string | null) {
    if (process.env.ZOREL_SERVER !== "1") return []
    const me = yield* Actor
    return (yield* connections.list).flatMap((s) => {
      if (!s.enabled || !s.url.startsWith(CONNECTOR) || !(s.projectId === null || s.projectId === projectId) || !hasOwnEnv(secrets, s.id, me.id)) return []
      const key = mcpEnv(secrets, s.id, me.id).Authorization?.replace(/^(Bearer|token)\s+/i, "")
      return key ? [key] : []
    })
  })
  // Which of several accounts a repository answers to, asked of GitHub once in a while (the Git panel looks often).
  const chosen = new Map<string, { key: string; at: number }>()
  const keyFor = Effect.fnUntraced(function* (keys: ReadonlyArray<string>, origin: Effect.Effect<string | null>) {
    if (keys.length < 2) return keys[0]
    const url = yield* origin
    const repo = url ? ghRepo(url.trim()) : undefined
    if (repo?.split("/").length !== 2) return keys[0] // not on github.com
    const id = JSON.stringify([repo, ...keys])
    const now = yield* Clock.currentTimeMillis
    const known = chosen.get(id)
    if (known && now - known.at < CHOSEN_MS) return known.key
    const reach = yield* Effect.forEach(keys, (key) => Effect.match(ask(key, `/repos/${repo}`), { onSuccess: reachOf, onFailure: () => 0 }), { concurrency: "unbounded" })
    const best = Math.max(...reach)
    const key = keys[reach.indexOf(best)]!
    // Kept only when it may push: a lesser answer may be the right account failing for a moment.
    if (best === 2) chosen.set(id, { key, at: now })
    return key
  })
  /** What signs git and gh in as the requesting person, with their account that reaches the repository at `origin` (looked up only when there are several); nothing on their own computer, or before they connect GitHub. */
  const signIn = Effect.fnUntraced(function* (projectId: string | null, origin: Effect.Effect<string | null>) {
    const key = yield* keyFor(yield* keysOf(projectId), origin)
    return key ? signedIn(key) : {}
  })
  /** Runs `work` signed in like that; when GitHub refuses, the failure says what the person can do. */
  const as = <A, E, R>(projectId: string | null, origin: Effect.Effect<string | null>, work: (env: Record<string, string>) => Effect.Effect<A, E | GitFailed, R>) =>
    Effect.flatMap(signIn(projectId, origin), (env) =>
      Effect.mapError(work(env), (e) => {
        const reason = process.env.ZOREL_SERVER === "1" && e instanceof GitFailed ? refusal(e.message, "GH_TOKEN" in env) : undefined
        return reason && e instanceof GitFailed ? new GitFailed({ message: e.message, reason }) : e
      })
    )
  /** The `-c` settings of a clone of `url` made signed in with `env`: who its commits are by. */
  const settings = (env: Record<string, string>, url: string) => (env.GH_TOKEN && /^https:\/\/github\.com\//i.test(url.trim()) ? author(env.GH_TOKEN) : Effect.succeed([]))
  /** The requesting person's repositories, of every account they connected, to start a project from. */
  // shortcut: the 100 last pushed; an older one is pasted as an address. Read more pages when someone misses one.
  const repositories = as(null, Effect.succeed(null), () =>
    Effect.gen(function* () {
      if (process.env.ZOREL_SERVER !== "1") return { git: "own", repositories: [] } satisfies GitHubRepositories
      const keys = yield* keysOf(null)
      if (keys.length === 0) return { git: "connect", repositories: [] } satisfies GitHubRepositories
      const answers = yield* Effect.forEach(keys, (key) => Effect.result(ask(key, "/user/repos?per_page=100&sort=pushed")), { concurrency: "unbounded" })
      const lists = answers.flatMap((a) => (a._tag === "Success" ? [repositoriesOf(a.success)] : []))
      // One account that refuses doesn't hide the others' repositories; when all do, the first says why.
      const refused = answers.find((a) => a._tag === "Failure")
      if (lists.length === 0 && refused?._tag === "Failure") return yield* refused.failure
      return { git: "ready", repositories: [...new Map(lists.flat().map((r) => [r.url, r])).values()] } satisfies GitHubRepositories
    })
  )
  return { signIn, as, settings, repositories } as const
})

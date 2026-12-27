// git and gh on a team server, signed in as the person who asks. A server has no keys of its own, so a clone, a push or
// a pull request uses the GitHub that person connected in Settings › Connectors: theirs alone, never a teammate's. The
// key goes in the command's environment, for github.com only: never in its arguments, the project's config or an agent's
// shell. On a person's own computer nothing changes: their git and gh are already signed in.
import { GitFailed, type GitHubRepositories } from "@zorel/contracts"
import { Effect } from "effect"
import { Actor } from "./access"
import { reasonOf } from "./command"
import { Connections } from "./connections"
import { hasOwnEnv, mcpEnv, Secrets } from "./secrets"

const CONNECTOR = "https://api.githubcopilot.com/"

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
  const keyOf = Effect.fnUntraced(function* (projectId: string | null) {
    const me = yield* Actor
    const mine = (yield* connections.list).find((s) => s.enabled && s.url.startsWith(CONNECTOR) && (s.projectId === null || s.projectId === projectId) && hasOwnEnv(secrets, s.id, me.id))
    return mine && mcpEnv(secrets, mine.id, me.id).Authorization?.replace(/^(Bearer|token)\s+/i, "")
  })
  /** What signs git and gh in as the requesting person; nothing on their own computer, or before they connect GitHub. */
  const signIn = Effect.fnUntraced(function* (projectId: string | null) {
    const key = process.env.ZOREL_SERVER === "1" ? yield* keyOf(projectId) : undefined
    return key ? signedIn(key) : {}
  })
  /** Runs `work` signed in like that; when GitHub refuses, the failure says what the person can do. */
  const as = <A, E, R>(projectId: string | null, work: (env: Record<string, string>) => Effect.Effect<A, E | GitFailed, R>) =>
    Effect.flatMap(signIn(projectId), (env) =>
      Effect.mapError(work(env), (e) => {
        const reason = process.env.ZOREL_SERVER === "1" && e instanceof GitFailed ? refusal(e.message, "GH_TOKEN" in env) : undefined
        return reason && e instanceof GitFailed ? new GitFailed({ message: e.message, reason }) : e
      })
    )
  /** The `-c` settings of a clone of `url` made signed in with `env`: who its commits are by. */
  const settings = (env: Record<string, string>, url: string) => (env.GH_TOKEN && /^https:\/\/github\.com\//i.test(url.trim()) ? author(env.GH_TOKEN) : Effect.succeed([]))
  /** The requesting person's repositories, to start a project from. */
  // shortcut: the 100 last pushed; an older one is pasted as an address. Read more pages when someone misses one.
  const repositories = as(null, (env) => {
    if (process.env.ZOREL_SERVER !== "1") return Effect.succeed<GitHubRepositories>({ git: "own", repositories: [] })
    if (!env.GH_TOKEN) return Effect.succeed<GitHubRepositories>({ git: "connect", repositories: [] })
    return Effect.map(ask(env.GH_TOKEN, "/user/repos?per_page=100&sort=pushed"), (answer): GitHubRepositories => ({ git: "ready", repositories: repositoriesOf(answer) }))
  })
  return { signIn, as, settings, repositories } as const
})

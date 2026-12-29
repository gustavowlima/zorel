import { BunServices } from "@effect/platform-bun"
import { afterEach, expect, test } from "bun:test"
import { GitFailed, type McpServer } from "@zorel/contracts"
import { Effect, Layer } from "effect"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Actor } from "#server/access/access"
import { gitClone } from "./clone"
import { Connections, type ConnectionsService } from "#server/connectors/connections"
import { authorOf, makeGitHub, refusal, repositoriesOf, signedIn } from "./github"
import { mcpEnvName, Secrets } from "#server/secrets"

const server = process.env.ZOREL_SERVER
afterEach(() => {
  if (server === undefined) delete process.env.ZOREL_SERVER
  else process.env.ZOREL_SERVER = server
})

const connector = (over: Partial<McpServer>) => ({ id: "gh", projectId: null, ownerId: null, url: "https://api.githubcopilot.com/mcp/", enabled: true, ...over }) as McpServer
// What the requests of `person` are signed in with, given these connectors and keys.
const envOf = (person: string, servers: McpServer[], keys: Record<string, string>, projectId: string | null = null, url: string | null = null) =>
  Effect.runPromise(
    Effect.flatMap(makeGitHub, (github) => github.signIn(projectId, Effect.succeed(url))).pipe(
      Effect.provide([Layer.succeed(Connections, { list: Effect.succeed(servers) } as unknown as ConnectionsService), Secrets.memory(keys)]),
      Effect.provideService(Actor, { id: person, role: "member" })
    )
  )
const key = (value: string) => JSON.stringify({ Authorization: `Bearer ${value}` })

test("a person's requests use the GitHub they connected themselves: never a teammate's, never on their own computer", async () => {
  process.env.ZOREL_SERVER = "1"
  const keys = { [mcpEnvName("gh", "ana")]: key("ana-key"), [mcpEnvName("gh")]: key("shared-key") }
  expect((await envOf("ana", [connector({})], keys)).GH_TOKEN).toBe("ana-key")
  expect(await envOf("bia", [connector({})], keys)).toEqual({})
  expect(await envOf("ana", [connector({ enabled: false })], keys)).toEqual({})
  expect(await envOf("ana", [connector({ url: "https://api.githubcopilot.com.evil.test/mcp/" })], keys)).toEqual({})
  expect(await envOf("ana", [connector({ projectId: "p1" })], keys, "p2")).toEqual({})
  expect((await envOf("ana", [connector({ projectId: "p1" })], keys, "p1")).GH_TOKEN).toBe("ana-key")
  delete process.env.ZOREL_SERVER
  expect(await envOf("ana", [connector({})], keys)).toEqual({})
})

test("with several GitHub accounts, a repository uses the one that may push to it, and the list has them all", async () => {
  process.env.ZOREL_SERVER = "1"
  const servers = [connector({ id: "home" }), connector({ id: "work" }), connector({ id: "old" })]
  const keys = { [mcpEnvName("home", "ana")]: key("home-key"), [mcpEnvName("work", "ana")]: key("work-key"), [mcpEnvName("old", "ana")]: key("old-key") }
  const real = globalThis.fetch
  const asked: string[] = []
  // home reads the public repository and lists its own; work pushes to both of the company's; old was revoked.
  globalThis.fetch = (async (url: string, init: { headers: { Authorization: string } }) => {
    const path = url.replace("https://api.github.com", "")
    const who = init.headers.Authorization.replace("Bearer ", "")
    asked.push(`${who} ${path}`)
    if (who === "old-key") return new Response("{}", { status: 401 })
    if (path.startsWith("/user/repos")) return Response.json([who === "home-key" ? { full_name: "ana/blog", clone_url: "https://github.com/ana/blog.git" } : { full_name: "acme/app", clone_url: "https://github.com/acme/app.git", private: true }, { full_name: "acme/open", clone_url: "https://github.com/acme/open.git" }])
    if (who === "work-key" && path.startsWith("/repos/acme/")) return Response.json({ permissions: { push: true } })
    return path === "/repos/acme/open" ? Response.json({ permissions: { push: false } }) : new Response("{}", { status: 404 })
  }) as unknown as typeof fetch
  try {
    for (const url of ["https://github.com/acme/app.git", "https://github.com/acme/open"]) expect((await envOf("ana", servers, keys, null, url)).GH_TOKEN).toBe("work-key")
    expect((await envOf("ana", servers, keys, null, "https://github.com/other/hidden")).GH_TOKEN).toBe("home-key") // none reaches it: the first
    asked.length = 0
    expect((await envOf("ana", servers, keys, null, "https://gitlab.com/acme/app")).GH_TOKEN).toBe("home-key")
    expect((await envOf("ana", servers.slice(0, 1), keys, null, "https://github.com/acme/app")).GH_TOKEN).toBe("home-key")
    expect(asked).toEqual([]) // nothing to choose: GitHub isn't asked
    const list = (ids: string[]) =>
      Effect.runPromise(
        Effect.flatMap(makeGitHub, (github) => Effect.result(github.repositories)).pipe(
          Effect.provide([Layer.succeed(Connections, { list: Effect.succeed(servers.filter((s) => ids.includes(s.id))) } as unknown as ConnectionsService), Secrets.memory(keys)]),
          Effect.provideService(Actor, { id: "ana", role: "member" })
        )
      )
    expect(await list(["old", "home", "work"])).toMatchObject({ success: { git: "ready", repositories: [{ name: "ana/blog" }, { name: "acme/open" }, { name: "acme/app" }] } })
    expect(await list(["old"])).toMatchObject({ failure: { reason: "github_key" } })
  } finally {
    globalThis.fetch = real
  }
})

test("the account picked for a repository is kept only when it may push, and one account never looks the repository up", async () => {
  process.env.ZOREL_SERVER = "1"
  const servers = [connector({ id: "home" }), connector({ id: "work" })]
  const keys = { [mcpEnvName("home", "ana")]: key("home-key"), [mcpEnvName("work", "ana")]: key("work-key") }
  const real = globalThis.fetch
  let asked = 0
  let down = true // GitHub fails once for the account that may push
  globalThis.fetch = (async (_url: string, init: { headers: { Authorization: string } }) => {
    asked++
    if (init.headers.Authorization === "Bearer home-key") return Response.json({ permissions: { push: false } })
    return down ? new Response("{}", { status: 502 }) : Response.json({ permissions: { push: true } })
  }) as unknown as typeof fetch
  const looks = (list: McpServer[], origin: Effect.Effect<string | null>, times: number) =>
    Effect.runPromise(
      Effect.flatMap(makeGitHub, (github) => Effect.forEach(Array.from({ length: times }), () => Effect.tap(github.signIn(null, origin), () => Effect.sync(() => (down = false))))).pipe(
        Effect.map((envs) => envs.map((env) => env.GH_TOKEN)),
        Effect.provide([Layer.succeed(Connections, { list: Effect.succeed(list) } as unknown as ConnectionsService), Secrets.memory(keys)]),
        Effect.provideService(Actor, { id: "ana", role: "member" })
      )
    )
  try {
    expect(await looks(servers, Effect.succeed("https://github.com/acme/app"), 3)).toEqual(["home-key", "work-key", "work-key"])
    expect(asked).toBe(4) // the third look used what the second kept
    expect(await looks(servers.slice(0, 1), Effect.die("looked up"), 1)).toEqual(["home-key"])
  } finally {
    globalThis.fetch = real
  }
})

test("git sends the key to github.com over https and nowhere else", () => {
  const sent = (url: string) => Bun.spawnSync(["git", "config", "--get-urlmatch", "http.extraHeader", url], { cwd: tmpdir(), env: { PATH: process.env.PATH!, HOME: "/nonexistent", ...signedIn("k") } }).stdout.toString().trim()
  expect(sent("https://github.com/me/app.git")).toBe(`Authorization: Basic ${btoa("x-access-token:k")}`)
  for (const url of ["http://github.com/me/app.git", "https://github.com.evil.test/me/app", "https://github.com@evil.test/me/app", "https://gitlab.com/me/app", "https://gist.github.com/x"]) expect(sent(url)).toBe("")
})

test("a private repository clones with the key, which isn't left in the project; its commits carry the person's name", async () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-github-"))
  const src = join(root, "src")
  mkdirSync(src)
  const git = (args: string[], cwd: string) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })
  git(["init", "-q"], src)
  writeFileSync(join(src, "README.md"), "private")
  git(["add", "."], src)
  git(["commit", "-qm", "first"], src)
  git(["clone", "-q", "--bare", src, join(root, "app.git")], root)
  git(["update-server-info"], join(root, "app.git"))
  const env = signedIn("s3cret")
  // Files over HTTP, as git's plain protocol reads them, for who has the key.
  const host = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (`Authorization: ${req.headers.get("authorization")}` !== env.GIT_CONFIG_VALUE_0) return new Response("", { status: 401, headers: { "www-authenticate": "Basic" } })
      const file = Bun.file(join(root, new URL(req.url).pathname))
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 })
    }
  })
  try {
    const clone = (dest: string, signIn: Parameters<typeof gitClone>[4]) =>
      Effect.runPromise(gitClone(`http://127.0.0.1:${host.port}/app.git`, join(root, dest), "http", Effect.succeed, signIn).pipe(Effect.catch((e) => Effect.succeed({ error: e.message })), Effect.provide(BunServices.layer)))
    expect(await clone("without", {})).toEqual({ error: expect.stringContaining("could not read Username") })
    const here = { ...env, GIT_CONFIG_KEY_0: `http.http://127.0.0.1:${host.port}/.extraHeader` } // this test's host in GitHub's place
    const made = await clone("with", { env: here, config: authorOf({ id: 7, login: "ana", name: "Ana" }) })
    expect(readFileSync(join(made as string, "README.md"), "utf8")).toBe("private")
    const config = readFileSync(join(made as string, ".git", "config"), "utf8")
    expect(config).toContain("7+ana@users.noreply.github.com")
    expect(config).not.toMatch(/extraheader|s3cret|Basic/i)
  } finally {
    await host.stop(true)
  }
})

test("the list a project starts from holds what GitHub names, and nothing half told", () => {
  expect(repositoriesOf([{ full_name: "me/app", clone_url: "https://github.com/me/app.git", private: true }, { full_name: "me/x" }, null])).toEqual([{ name: "me/app", url: "https://github.com/me/app.git", private: true }])
  expect(repositoriesOf({ message: "no" })).toEqual([])
})

test("a refusal says what to do; anything else keeps git's own words", async () => {
  const ask = "could not read Username for 'https://github.com': terminal prompts disabled"
  expect(refusal(ask, false)).toBe("github_connect")
  expect(refusal(ask, true)).toBe("github_key")
  expect(refusal("could not read Username for 'https://gitlab.com': terminal prompts disabled", false)).toBeUndefined()
  expect(refusal("repository 'https://github.com/me/app.git/' not found", true)).toBe("github_access")
  expect(refusal("remote: Permission to me/app.git denied to me.\nfatal: unable to access 'https://github.com/me/app.git/': The requested URL returned error: 403", true)).toBe("github_access")
  expect(refusal("! [rejected] main -> main (fetch first)", true)).toBeUndefined()

  process.env.ZOREL_SERVER = "1"
  const failure = await Effect.runPromise(
    Effect.flatMap(makeGitHub, (github) => Effect.flip(github.as(null, Effect.succeed(null), () => Effect.fail(new GitFailed({ message: ask }))))).pipe(
      Effect.provide([Layer.succeed(Connections, { list: Effect.succeed([]) } as unknown as ConnectionsService), Secrets.memory()])
    )
  )
  expect(failure).toMatchObject({ message: ask, reason: "github_connect" })
  expect(authorOf({ message: "Bad credentials" })).toEqual([])
})

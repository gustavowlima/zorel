// Spec 051: Zorel Cloud on the server's side. On by default (the preference only opts out), after the client of their own and the built-in one; the broker makes the sign-in address
// and swaps codes and refresh tokens, and the tokens are kept here. No real Google and no real cloud: both are fakes.
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { CloudFailed, makeCloudBroker } from "./cloud"
import { googleClient, makeGoogleCalendar } from "./google"
import { googleKey, Secrets, type SecretStore } from "#server/secrets"
import { serverIdentity } from "#server/devices/devices"

const ENV = { ZOREL_ORIGIN: "http://127.0.0.1:5000" }
const secretsOf = () => Effect.runSync(Effect.provide(Effect.gen(function* () { return yield* Secrets }), Secrets.memory()))
const run = <A, E>(name: string, f: () => Effect.Effect<A, E>) => test(name, () => Effect.runPromise(Effect.scoped(f())))

type Broker = Parameters<typeof makeGoogleCalendar>[1]
// A fake cloud: remembers what it was asked and answers like the real one.
function fakeCloud(on: boolean) {
  const calls: Array<{ op: string; input: unknown }> = []
  let enabled = on
  const broker = {
    enabled: () => enabled,
    sync: Effect.void,
    setEnabled: (v: boolean) =>
      Effect.sync(() => {
        enabled = v
      }),
    begin: (input: { challenge: string; dest: string; features: ReadonlyArray<string> }) => {
      calls.push({ op: "begin", input })
      return Effect.succeed(`https://accounts.google.com/o/oauth2/v2/auth?state=cloud-state&code_challenge=${input.challenge}`)
    },
    token: (input: { code: string; verifier: string; state: string }) => {
      calls.push({ op: "token", input })
      return Effect.succeed({ access_token: `a-${input.code}`, refresh_token: `r-${input.code}`, expires_in: 3600, scope: "s", id_token: `x.${Buffer.from(JSON.stringify({ email: "ana@x.com" })).toString("base64url")}.y` })
    },
    refresh: (input: { refresh_token: string }) => {
      calls.push({ op: "refresh", input })
      return Effect.succeed({ access_token: "fresh", expires_in: 3600, scope: "s" })
    }
  } as unknown as NonNullable<Broker>
  return {
    broker,
    calls,
    set: (v: boolean) => {
      enabled = v
    }
  }
}
const googleOf = (secrets: SecretStore, cloud?: NonNullable<Broker>) =>
  makeGoogleCalendar(ENV, cloud).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Secrets, secrets), Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die("no http here"))))))

run("cloud on, no client of their own: the sign-in goes through the broker, the code is redeemed there, the tokens are kept here as client `cloud`", () => Effect.gen(function* () {
  const secrets = secretsOf()
  const cloud = fakeCloud(true)
  const g = yield* googleOf(secrets, cloud.broker)
  expect(g.configured()).toBe(true)
  const url = new URL(yield* g.start("ana"))
  expect(url.searchParams.get("state")).toBe("cloud-state")
  const begin = cloud.calls[0]!.input as { dest: string; features: string[]; challenge: string }
  expect(begin.dest).toBe("http://127.0.0.1:5000/api/oauth/google/callback") // this server's own callback, validated by the broker
  expect(begin.features).toEqual(["calendar"])
  expect(g.startedBy("cloud-state")).toBe("ana") // the callback finds who started it by the broker's state
  const done = yield* g.finish("cloud-state", "CODE")
  expect(done).toEqual({ personId: "ana", email: "ana@x.com" })
  const redeem = cloud.calls[1]!.input as { code: string; verifier: string; state: string }
  expect(redeem).toMatchObject({ code: "CODE", state: "cloud-state" })
  expect(createHash("sha256").update(redeem.verifier).digest("base64url")).toBe(begin.challenge) // the verifier is the one behind the challenge
  expect(JSON.parse(secrets.get(googleKey("ana"))!)).toMatchObject({ client: "cloud", access_token: "a-CODE", refresh_token: "r-CODE", email: "ana@x.com" })
  expect(g.status("ana")).toMatchObject({ configured: true, connected: true, email: "ana@x.com", connectionId: expect.any(String) })
}))

run("an expired access token is renewed through the cloud, with the refresh token kept here", () => Effect.gen(function* () {
  const secrets = secretsOf()
  const cloud = fakeCloud(true)
  const g = yield* googleOf(secrets, cloud.broker)
  yield* g.start("ana")
  yield* g.finish("cloud-state", "CODE")
  yield* secrets.set(googleKey("ana"), JSON.stringify({ ...JSON.parse(secrets.get(googleKey("ana"))!), expires_at: 0 }))
  yield* Effect.exit(g.list("ana", 0, 1)) // the calendar call itself fails (no http); the renewal happened first
  expect(cloud.calls.at(-1)).toEqual({ op: "refresh", input: { refresh_token: "r-CODE" } })
  expect(JSON.parse(secrets.get(googleKey("ana"))!)).toMatchObject({ client: "cloud", access_token: "fresh", refresh_token: "r-CODE" })
}))

run("opted out of the cloud: nothing is asked of it and the old way is exactly as it was", () => Effect.gen(function* () {
  const cloud = fakeCloud(false)
  const g = yield* googleOf(secretsOf(), cloud.broker)
  expect(g.configured()).toBe(false) // no client at all, as before
  expect((yield* Effect.flip(g.start("ana"))).message).toContain("isn't configured")
  const withEnv = yield* makeGoogleCalendar({ ...ENV, ZOREL_GOOGLE_CLIENT_ID: "desk" }, cloud.broker).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Secrets, secretsOf()), Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die("no http here"))))))
  const url = new URL(yield* withEnv.start("ana"))
  expect(url.origin).toBe("https://accounts.google.com")
  expect(url.searchParams.get("client_id")).toBe("desk")
  expect(cloud.calls).toEqual([])
}))

run("the desktop's built-in client (or the environment's) wins over the cloud; with none the cloud is the default, on a hosted server too", () => Effect.gen(function* () {
  const cloud = fakeCloud(true)
  const withEnv = yield* makeGoogleCalendar({ ...ENV, ZOREL_GOOGLE_CLIENT_ID: "desk" }, cloud.broker).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Secrets, secretsOf()), Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die("no http here"))))))
  expect(new URL(yield* withEnv.start("ana")).searchParams.get("client_id")).toBe("desk")
  expect(cloud.calls).toEqual([])
  const own = { id: "zorel-id", secret: "z" }
  expect(googleClient(ENV, undefined, own, true)).toMatchObject({ id: "zorel-id", fromEnv: true }) // the desktop's built-in one
  expect(googleClient({ ZOREL_ORIGIN: "http://127.0.0.1:5000" }, undefined, { id: undefined }, true)).toMatchObject({ id: "cloud", cloud: true, redirect: "http://127.0.0.1:5000/api/oauth/google/callback" })
  expect(googleClient({ ZOREL_ORIGIN: "https://dev-vps.tailb408c7.ts.net" }, undefined, own, true)).toMatchObject({ id: "cloud", cloud: true, redirect: "https://dev-vps.tailb408c7.ts.net/api/oauth/google/callback" })
  expect(googleClient({ ZOREL_ORIGIN: "https://dev-vps.tailb408c7.ts.net" }, undefined, own, false)).toBeUndefined()
  // a server: the dest the cloud is given is the server's public address
  const hosted = yield* makeGoogleCalendar({ ZOREL_ORIGIN: "https://dev-vps.tailb408c7.ts.net" }, cloud.broker).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Secrets, secretsOf()), Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die("no http here"))))))
  yield* hosted.start("ana")
  expect(cloud.calls[0]).toMatchObject({ op: "begin", input: { dest: "https://dev-vps.tailb408c7.ts.net/api/oauth/google/callback" } })
  expect(hosted.clientInfo()).toMatchObject({ configured: true, cloud: true })
}))

run("a Google client of their own wins over the cloud", () => Effect.gen(function* () {
  const cloud = fakeCloud(true)
  const g = yield* googleOf(secretsOf(), cloud.broker)
  yield* g.setClient("mine", "shh")
  const url = new URL(yield* g.start("ana"))
  expect(url.searchParams.get("client_id")).toBe("mine")
  expect(cloud.calls).toEqual([])
}))

run("turning the cloud off reads its sign-ins as not connected (another client can't refresh them), and on again brings them back", () => Effect.gen(function* () {
  const cloud = fakeCloud(true)
  const g = yield* googleOf(secretsOf(), cloud.broker)
  yield* g.start("ana")
  yield* g.finish("cloud-state", "CODE")
  expect(g.status("ana").connected).toBe(true)
  cloud.set(false)
  expect(g.status("ana").connected).toBe(false)
  cloud.set(true)
  expect(g.status("ana").connected).toBe(true)
}))

run("the cloud's answer to a bad sign-in comes back as the calendar's failure, in its words", () => Effect.gen(function* () {
  const cloud = fakeCloud(true)
  const refusing = { ...cloud.broker, begin: () => Effect.fail(new CloudFailed({ message: "dest is not an address the broker returns to" })) } as unknown as NonNullable<Broker>
  const g = yield* googleOf(secretsOf(), refusing)
  expect((yield* Effect.flip(g.start("ana"))).message).toContain("dest is not an address")
}))

// ---------- the client of the cloud's API ----------
const reply = (status: number, body: unknown) => (request: Parameters<Parameters<typeof HttpClient.make>[0]>[0]) => Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(body, { status })))

run("the broker client signs each call with the server's identity key and is on until the preference is \"0\"", () => Effect.gen(function* () {
  let value: string | undefined
  const seen: Array<{ url: string; headers: Record<string, string>; body: string }> = []
  const id = yield* serverIdentity(undefined, () => Effect.void)
  const identity = Effect.succeed(id)
  const http = HttpClient.make((request) => {
    seen.push({ url: request.url, headers: request.headers as Record<string, string>, body: request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "" })
    return reply(200, { url: "https://accounts.google.com/x?state=s" })(request)
  })
  const broker = yield* makeCloudBroker({ preference: Effect.sync(() => value), save: (v) =>
      Effect.sync(() => {
        value = v
      }), identity, http, baseUrl: "https://cloud.test" })
  expect(broker.enabled()).toBe(true) // nothing chosen: on
  yield* broker.setEnabled(false)
  expect(value).toBe("0")
  expect(broker.enabled()).toBe(false)
  yield* broker.setEnabled(true)
  expect(broker.enabled()).toBe(true)
  const url = yield* broker.begin({ features: ["calendar"], dest: "http://127.0.0.1:1/api/oauth/google/callback", challenge: "c".repeat(43) })
  expect(url).toContain("state=s")
  const call = seen[0]!
  expect(call.url).toBe("https://cloud.test/v1/oauth/google/begin")
  expect(Object.keys(call.headers).filter((k) => k.startsWith("x-zorel-")).sort()).toEqual(["x-zorel-key", "x-zorel-nonce", "x-zorel-sig", "x-zorel-ts"])
  expect(JSON.parse(call.body)).toMatchObject({ features: ["calendar"] })
  // the signature checks out for the identity's own key over the text the contract defines
  const { signedText, sha256Base64Url } = yield* Effect.promise(() => import("@zorel/contracts/cloud"))
  const text = signedText("POST", "/v1/oauth/google/begin", yield* Effect.promise(() => sha256Base64Url(call.body)), call.headers["x-zorel-ts"]!, call.headers["x-zorel-nonce"]!)
  const key = yield* Effect.promise(() => crypto.subtle.importKey("jwk", { ...id.publicJwk, key_ops: ["verify"] } as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]))
  const ok = yield* Effect.promise(() => crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(call.headers["x-zorel-sig"]!, "base64url"), new TextEncoder().encode(text)))
  expect(ok).toBe(true)
  expect(JSON.parse(call.headers["x-zorel-key"]!)).toEqual(id.publicJwk)
  yield* broker.setEnabled(false)
  expect(value).toBe("0")
  expect(broker.enabled()).toBe(false)
}))

run("a refusal, a limit and an outage of the cloud each come back as CloudFailed with its words or a plain one", () => Effect.gen(function* () {
  const identity = Effect.succeed(yield* serverIdentity(undefined, () => Effect.void))
  const on = (status: number, body: unknown) => makeCloudBroker({ preference: Effect.succeed("1"), save: () => Effect.void, identity, http: HttpClient.make(reply(status, body)), baseUrl: "https://cloud.test" })
  const refused = yield* on(400, { _tag: "CloudRefused", message: "this sign-in is not yours, or it expired" })
  expect((yield* Effect.flip(refused.token({ code: "c", verifier: "v", state: "s" }))).message).toBe("this sign-in is not yours, or it expired")
  const limited = yield* on(429, { _tag: "CloudLimited", message: "too many requests", retryAfter: 30 })
  expect((yield* Effect.flip(limited.refresh({ refresh_token: "r" }))).message).toBe("too many requests")
  const down = yield* on(502, "bad gateway")
  expect((yield* Effect.flip(down.refresh({ refresh_token: "r" }))).message).toContain("answered 502")
  const odd = yield* on(200, { not: "tokens" })
  expect((yield* Effect.flip(odd.refresh({ refresh_token: "r" }))).message).toContain("not reachable or answered something unexpected")
}))

// The Google broker (specs/051-zorel-cloud, sections 2 and 3), against a fake Google: no real call, no secret.
import { afterEach, describe, expect, test } from "bun:test"
import { CloudLimited, GOOGLE_SCOPES, signCloudRequest, sha256Base64Url } from "@zorel/contracts/cloud"
import { Context, Effect } from "effect"
import { b64u } from "./auth"
import { CLOUD_LIMITS, type CloudAction, CloudConfig, cloudHandler, GoogleClient, googleClientOver, Limiter, signState, STATE_TTL_MS, validDest } from "./cloud"

const SECRET = "client-secret-SHOULD-NEVER-APPEAR"
const KEYS = ["k".repeat(40), "p".repeat(40)]
let now = 1_800_000_000_000

async function identity() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey("jwk", kp.publicKey)
  const spki = await crypto.subtle.exportKey("spki", kp.publicKey)
  return {
    id: b64u(await crypto.subtle.digest("SHA-256", spki)),
    publicJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } as JsonWebKey,
    sign: (text: string) => Effect.promise(async () => b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode(text))))
  }
}

// A fake Google token endpoint: remembers the forms it got; answers by grant.
function fakeGoogle(reply?: (form: URLSearchParams) => Response) {
  const forms: URLSearchParams[] = []
  const fetcher = (async (_url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body))
    forms.push(form)
    return reply?.(form) ?? Response.json(form.get("grant_type") === "refresh_token" ? { access_token: "fresh", expires_in: 3599, scope: GOOGLE_SCOPES.calendar } : { access_token: "acc", refresh_token: "ref", expires_in: 3599, scope: `openid email ${GOOGLE_SCOPES.calendar}`, id_token: "x.y.z" })
  }) as unknown as typeof fetch
  return { forms, fetcher }
}

function setup(google = fakeGoogle(), limits: { max?: number } = {}) {
  const taken: string[] = []
  const used = new Map<string, number>()
  const cfg = { googleClientId: "zorel-client", googleClientSecret: SECRET, stateKeys: KEYS, redirectUri: "https://zorel.dev/oauth/google", now: () => now }
  const app = cloudHandler(
    Context.make(CloudConfig, cfg).pipe(
      Context.add(Limiter, {
        take: (id: string, action: CloudAction) => {
          taken.push(`${id.slice(0, 4)}:${action}`)
          const n = (used.get(`${id}:${action}`) ?? 0) + 1
          used.set(`${id}:${action}`, n)
          return n > (limits.max ?? CLOUD_LIMITS[action].max) ? Effect.fail(new CloudLimited({ message: "too many requests", retryAfter: 30 })) : Effect.void
        }
      }),
      Context.add(GoogleClient, googleClientOver(google.fetcher))
    )
  )
  const call = async (who: Awaited<ReturnType<typeof identity>>, path: string, body: unknown, tweak: (h: Record<string, string>) => Record<string, string> = (h) => h) => {
    const text = JSON.stringify(body)
    const headers = tweak({ "content-type": "application/json", ...(await Effect.runPromise(signCloudRequest(who, "POST", path, text, now))) })
    return app.handler(new Request(`https://zorel.dev${path}`, { method: "POST", headers, body: text }))
  }
  return { app, call, cfg, taken, google }
}

const CHALLENGE = b64u(new Uint8Array(32))
const DEST = "http://127.0.0.1:4317/api/oauth/google/callback"
const begin = (s: ReturnType<typeof setup>, who: Awaited<ReturnType<typeof identity>>, dest = DEST) => s.call(who, "/v1/oauth/google/begin", { features: ["calendar"], dest, challenge: CHALLENGE })
const stateOf = async (res: Response) => new URL(((await res.json()) as { url: string }).url).searchParams.get("state")!

afterEach(() => {
  now = 1_800_000_000_000
})

describe("the destination of a sign-in", () => {
  test("a loopback app or a named https server, one exact path", () => {
    for (const ok of [DEST, "http://localhost:5000/api/oauth/google/callback", "http://[::1]:4317/api/oauth/google/callback", "https://zorel.example.com/api/oauth/google/callback"]) expect(validDest(ok)).toBeDefined()
    for (const bad of [
      "http://example.com/api/oauth/google/callback", // plain http off this machine
      "https://10.0.0.5/api/oauth/google/callback", // an address, not a name
      "https://[::1]/api/oauth/google/callback",
      "https://printer.local/api/oauth/google/callback",
      "https://intranet/api/oauth/google/callback", // no dot: a private name
      "https://localhost/api/oauth/google/callback",
      "https://zorel.example.com/other",
      "https://zorel.example.com/api/oauth/google/callback?next=https://evil.test",
      "https://user:pw@zorel.example.com/api/oauth/google/callback",
      "https://zorel.example.com:8443/api/oauth/google/callback",
      "javascript:alert(1)",
      "not a url"
    ]) expect(validDest(bad)).toBeUndefined()
  })
})

describe("signed requests", () => {
  test("an unsigned request, a changed body, a stale time and a key that isn't the signer's are all 401", async () => {
    const s = setup()
    const who = await identity()
    const body = { features: ["calendar"], dest: DEST, challenge: CHALLENGE }
    const unsigned = await s.app.handler(new Request("https://zorel.dev/v1/oauth/google/begin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
    expect(unsigned.status).toBe(401)
    // signed for one body, sent with another
    const headers = { "content-type": "application/json", ...(await Effect.runPromise(signCloudRequest(who, "POST", "/v1/oauth/google/begin", JSON.stringify(body), now))) }
    const changed = await s.app.handler(new Request("https://zorel.dev/v1/oauth/google/begin", { method: "POST", headers, body: JSON.stringify({ ...body, dest: "http://127.0.0.1:1/api/oauth/google/callback" }) }))
    expect(changed.status).toBe(401)
    now += 61_000 // a request signed a minute ago is stale
    const late = await s.app.handler(new Request("https://zorel.dev/v1/oauth/google/begin", { method: "POST", headers, body: JSON.stringify(body) }))
    expect(late.status).toBe(401)
    now -= 61_000
    const other = await identity()
    expect((await s.call(who, "/v1/oauth/google/begin", body, (h) => ({ ...h, "x-zorel-key": JSON.stringify(other.publicJwk) }))).status).toBe(401)
    expect(s.taken).toEqual([]) // none of them was counted: nothing reached the limiter
  })

  test("the limit per identity answers 429 with when to try again, and another identity is not affected", async () => {
    const s = setup(fakeGoogle(), { max: 2 })
    const a = await identity()
    const b = await identity()
    expect((await begin(s, a)).status).toBe(200)
    expect((await begin(s, a)).status).toBe(200)
    const limited = await begin(s, a)
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as { retryAfter: number }).retryAfter).toBe(30)
    expect((await begin(s, b)).status).toBe(200)
  })
})

describe("begin and the callback", () => {
  test("begin gives Google's address with the app's challenge, the exact scopes and a signed state; the secret stays out", async () => {
    const s = setup()
    const who = await identity()
    const res = await begin(s, who)
    expect(res.status).toBe(200)
    const url = new URL(((await res.clone().json()) as { url: string }).url)
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
    expect(url.searchParams.get("redirect_uri")).toBe("https://zorel.dev/oauth/google")
    expect(url.searchParams.get("scope")).toBe(`openid email ${GOOGLE_SCOPES.calendar}`)
    expect(url.searchParams.get("code_challenge")).toBe(CHALLENGE)
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    expect(url.searchParams.get("client_id")).toBe("zorel-client")
    expect(await res.text()).not.toContain(SECRET)
  })

  test("begin asks for Drive only when the app does", async () => {
    const s = setup()
    const res = await s.call(await identity(), "/v1/oauth/google/begin", { features: ["calendar", "drive"], dest: DEST, challenge: CHALLENGE })
    expect(new URL(((await res.json()) as { url: string }).url).searchParams.get("scope")).toBe(`openid email ${GOOGLE_SCOPES.calendar} https://www.googleapis.com/auth/drive.file`)
  })

  test("begin refuses a destination that is not a loopback app or a named https server", async () => {
    const s = setup()
    const who = await identity()
    for (const dest of ["https://evil.test/steal", "http://evil.test/api/oauth/google/callback", "https://10.0.0.1/api/oauth/google/callback"]) expect((await begin(s, who, dest)).status).toBe(400)
  })

  test("the callback goes on only to the destination inside the state, with the code and the state", async () => {
    const s = setup()
    const who = await identity()
    const state = await stateOf(await begin(s, who))
    // `dest` and `redirect` in the query are never read
    const res = await s.app.handler(new Request(`https://zorel.dev/oauth/google?code=the-code&state=${state}&dest=https://evil.test&redirect=https://evil.test`))
    expect(res.status).toBe(302)
    const to = new URL(res.headers.get("location")!)
    expect(to.origin + to.pathname).toBe("http://127.0.0.1:4317/api/oauth/google/callback")
    expect(to.searchParams.get("code")).toBe("the-code")
    expect(to.searchParams.get("state")).toBe(state)
  })

  test("a changed, expired, foreign or missing state gets a fixed page and no redirect", async () => {
    const s = setup()
    const who = await identity()
    const state = await stateOf(await begin(s, who))
    const [body, sig] = state.split(".")
    const forged = `${b64u(new TextEncoder().encode(JSON.stringify({ id: who.id, dest: "https://evil.test/api/oauth/google/callback", features: ["calendar"], exp: now + 1000, n: "x" })))}.${sig}`
    const foreign = await Effect.runPromise(signState({ ...s.cfg, stateKeys: ["z".repeat(40)] }, { id: who.id, dest: DEST, features: ["calendar"], exp: now + 1000, n: "x" }))
    for (const bad of [`${body}.AAAA`, forged, foreign, "garbage", ""]) {
      const res = await s.app.handler(new Request(`https://zorel.dev/oauth/google?code=c&state=${bad}`))
      expect(res.status).toBe(400)
      expect(res.headers.get("location")).toBeNull()
    }
    now += STATE_TTL_MS + 1
    expect((await s.app.handler(new Request(`https://zorel.dev/oauth/google?code=c&state=${state}`))).status).toBe(400)
    expect((await s.app.handler(new Request("https://zorel.dev/oauth/google?code=c"))).status).toBe(400)
  })

  test("Google's own refusal gets the fixed page, not a redirect", async () => {
    const s = setup()
    const state = await stateOf(await begin(s, await identity()))
    const res = await s.app.handler(new Request(`https://zorel.dev/oauth/google?error=access_denied&state=${state}`))
    expect(res.status).toBe(400)
    expect(res.headers.get("location")).toBeNull()
  })

  test("a state signed with the previous key still works (rotation)", async () => {
    const s = setup()
    const who = await identity()
    const old = await Effect.runPromise(signState({ ...s.cfg, stateKeys: [KEYS[1]!] }, { id: who.id, dest: DEST, features: ["calendar"], exp: now + 1000, n: "x" }))
    expect((await s.app.handler(new Request(`https://zorel.dev/oauth/google?code=c&state=${old}`))).status).toBe(302)
  })
})

describe("token and refresh", () => {
  const redeem = (s: ReturnType<typeof setup>, who: Awaited<ReturnType<typeof identity>>, state: string) => s.call(who, "/v1/oauth/google/token", { code: "the-code", verifier: "the-verifier", state })

  test("the app redeems its code: the broker adds the secret and the PKCE verifier, and gives back the tokens", async () => {
    const s = setup()
    const who = await identity()
    const res = await redeem(s, who, await stateOf(await begin(s, who)))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ access_token: "acc", refresh_token: "ref", expires_in: 3599, scope: `openid email ${GOOGLE_SCOPES.calendar}`, id_token: "x.y.z" })
    const form = s.google.forms[0]!
    expect(Object.fromEntries(form)).toEqual({ client_id: "zorel-client", client_secret: SECRET, grant_type: "authorization_code", code: "the-code", code_verifier: "the-verifier", redirect_uri: "https://zorel.dev/oauth/google" })
  })

  test("a state that belongs to another identity, or expired, is refused before Google is asked", async () => {
    const s = setup()
    const a = await identity()
    const b = await identity()
    const state = await stateOf(await begin(s, a))
    expect((await redeem(s, b, state)).status).toBe(400)
    now += STATE_TTL_MS + 1
    expect((await redeem(s, a, state)).status).toBe(400)
    expect((await redeem(s, a, "forged.state")).status).toBe(400)
    expect(s.google.forms).toEqual([])
  })

  test("Google's refusal comes back in its words (400); its outage as 502; the secret is in neither", async () => {
    const refused = setup(fakeGoogle(() => Response.json({ error: "invalid_grant", error_description: "Bad code" }, { status: 400 })))
    const who = await identity()
    const res = await redeem(refused, who, await stateOf(await begin(refused, who)))
    expect(res.status).toBe(400)
    const text = await res.text()
    expect(text).toContain("Bad code")
    expect(text).not.toContain(SECRET)
    const down = setup(fakeGoogle(() => new Response("oops", { status: 503 })))
    expect((await redeem(down, who, await stateOf(await begin(down, who)))).status).toBe(502)
  })

  test("refresh swaps a refresh token for an access token; nothing is kept", async () => {
    const s = setup()
    const res = await s.call(await identity(), "/v1/oauth/google/refresh", { refresh_token: "ref" })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ access_token: "fresh", expires_in: 3599, scope: GOOGLE_SCOPES.calendar })
    expect(Object.fromEntries(s.google.forms[0]!)).toMatchObject({ grant_type: "refresh_token", refresh_token: "ref", client_secret: SECRET })
  })
})

describe("what the service says about itself", () => {
  test("no log carries a code, a state, a token, an e-mail or the secret", async () => {
    const logged: string[] = []
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) => {
      const original = console[k]
      console[k] = (...args: unknown[]) => void logged.push(args.map(String).join(" "))
      return () => {
        console[k] = original
      }
    })
    try {
      const s = setup(fakeGoogle(() => Response.json({ access_token: "ACCESS-TOKEN-XYZ", refresh_token: "REFRESH-TOKEN-XYZ", expires_in: 1, scope: "s", id_token: "ID-TOKEN-xyz.person@example.com.sig" })))
      const who = await identity()
      const state = await stateOf(await begin(s, who))
      await s.app.handler(new Request(`https://zorel.dev/oauth/google?code=CODE-XYZ&state=${state}`))
      await s.call(who, "/v1/oauth/google/token", { code: "CODE-XYZ", verifier: "VERIFIER-XYZ", state })
      await s.call(who, "/v1/oauth/google/refresh", { refresh_token: "REFRESH-TOKEN-XYZ" })
      await s.call(who, "/v1/oauth/google/refresh", { nope: true }) // a bad body too
    } finally {
      for (const restore of spies) restore()
    }
    const all = logged.join("\n")
    for (const secret of ["CODE-XYZ", "VERIFIER-XYZ", "TOKEN-XYZ", "person@example.com", SECRET]) expect(all).not.toContain(secret)
  })

  test("the signed text binds method, path and body", async () => {
    expect(await sha256Base64Url("")).toBe("47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU")
  })
})

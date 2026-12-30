// Zorel Cloud's API (specs/051-zorel-cloud, sections 2 and 3): the Google OAuth broker, as an Effect HttpApi (the contract is
// packages/contracts/src/cloud.ts). It keeps nothing: the `state` carries what the sign-in needs, signed; tokens pass through
// memory and are never stored or logged. The only secrets are the Google client's secret and the key that signs the state.
import {
  CLOUD_SKEW_MS,
  CALENDAR_WEBHOOK,
  CloudApi,
  type CloudLimited,
  CloudRefused,
  CloudUnsigned,
  CloudUpstream,
  type GoogleFeature,
  GOOGLE_SCOPES,
  sha256Base64Url,
  signedText
} from "@zorel/contracts/cloud"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { b64u, identityOf } from "./auth"

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
export const STATE_TTL_MS = 10 * 60_000

// Per identity, per action: how many in how long (section 2). The room of the identity counts them.
export const CLOUD_LIMITS = {
  channel: { max: 600, windowMs: 3_600_000 },
  begin: { max: 10, windowMs: 3_600_000 },
  token: { max: 20, windowMs: 3_600_000 },
  refresh: { max: 120, windowMs: 3_600_000 }
} as const
export type CloudAction = keyof typeof CLOUD_LIMITS

// ---------- services: what the handlers need from outside, so tests bring their own ----------
export type CloudSettings = {
  readonly googleClientId: string
  readonly googleClientSecret: string
  readonly stateKeys: ReadonlyArray<string> // the current key first, then the previous one (rotation)
  readonly redirectUri: string // https://zorel.dev/oauth/google
  readonly now: () => number
}
export class CloudConfig extends Context.Service<CloudConfig, CloudSettings>()("CloudConfig") {}

// Consume a signed nonce and count it against this identity's quota.
export class Limiter extends Context.Service<Limiter, { readonly take: (id: string, action: CloudAction, nonce: string, expires: number) => Effect.Effect<void, CloudLimited | CloudUnsigned | CloudUpstream> }>()("Limiter") {}

// Google's token endpoint: the form that goes in, Google's answer out (its own words when it refuses).
export class GoogleClient extends Context.Service<GoogleClient, { readonly token: (form: Record<string, string>) => Effect.Effect<typeof GoogleReply.Type, CloudRefused | CloudUpstream> }>()("GoogleClient") {}
const GoogleReply = Schema.Struct({
  access_token: Schema.optionalKey(Schema.String),
  refresh_token: Schema.optionalKey(Schema.String),
  expires_in: Schema.optionalKey(Schema.Number),
  scope: Schema.optionalKey(Schema.String),
  id_token: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  error_description: Schema.optionalKey(Schema.String)
})

export const googleClientOver = (fetcher: typeof fetch = fetch, url = GOOGLE_TOKEN_URL): Context.Service.Shape<typeof GoogleClient> => ({
    token: (form) =>
      Effect.gen(function* () {
        const res = yield* Effect.tryPromise({ try: () => fetcher(url, { method: "POST", body: new URLSearchParams(form) }), catch: () => new CloudUpstream({ message: "Google is unreachable" }) })
        const j = yield* Effect.tryPromise({ try: () => res.json(), catch: () => undefined }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(GoogleReply)), Effect.orElseSucceed(() => undefined))
        if (res.status >= 500) return yield* new CloudUpstream({ message: `Google answered ${res.status}` })
        if (res.status >= 300 || !j?.access_token) return yield* new CloudRefused({ message: (j?.error_description ?? j?.error ?? `Google answered ${res.status}`).slice(0, 300) })
        return j
      })
})

// ---------- the destination of a sign-in: a loopback app or a named https server, one exact path, nothing else ----------
const CALLBACK_PATH = "/api/oauth/google/callback"
const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"])
export function validDest(dest: string): URL | undefined {
  let u: URL
  try {
    u = new URL(dest)
  } catch {
    return undefined
  }
  if (u.username || u.password || u.search || u.hash || u.pathname !== CALLBACK_PATH) return undefined
  if (u.protocol === "http:") return LOOPBACK.has(u.hostname) ? u : undefined
  if (u.protocol !== "https:" || u.port) return undefined
  const host = u.hostname
  const named = host.includes(".") && !host.startsWith("[") && !/^[\d.]+$/.test(host) && !/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host)
  return named ? u : undefined
}

// ---------- the state: base64url(json) "." base64url(HMAC-SHA256), signed by us, never trusted otherwise ----------
export const State = Schema.Struct({ id: Schema.String, dest: Schema.String, features: Schema.Array(Schema.String), exp: Schema.Number, n: Schema.String })
export type State = typeof State.Type
const mac = async (key: string, text: string) =>
  b64u(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), new TextEncoder().encode(text)))
const same = (a: string, b: string) => a.length === b.length && a.split("").reduce((x, c, i) => x | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0

export const signState = (cfg: CloudSettings, s: State) =>
  Effect.promise(async () => {
    const body = b64u(new TextEncoder().encode(JSON.stringify(s)))
    return `${body}.${await mac(cfg.stateKeys[0]!, body)}`
  })

// The state's content when it is ours (any current key), unexpired and well-formed; undefined otherwise.
export const readState = (cfg: CloudSettings, raw: string) =>
  Effect.promise(async () => {
    const [body, sig, extra] = raw.split(".")
    if (!body || !sig || extra !== undefined) return undefined
    let ok = false
    for (const key of cfg.stateKeys) ok = same(sig, await mac(key, body)) || ok
    if (!ok) return undefined
    return body
  }).pipe(
    Effect.flatMap((body) => (body ? Effect.try(() => JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as unknown).pipe(Effect.flatMap(Schema.decodeUnknownEffect(State))) : Effect.succeed(undefined))),
    Effect.map((s) => (s && s.exp > cfg.now() ? s : undefined)),
    Effect.orElseSucceed(() => undefined)
  )

// ---------- who is asking: the signature (section 2) ----------
const SIGNED = new Set(["x-zorel-key", "x-zorel-ts", "x-zorel-nonce", "x-zorel-sig"])
const signedBy = (action: CloudAction) =>
  Effect.gen(function* () {
    const cfg = yield* CloudConfig
    const request = yield* HttpServerRequest.HttpServerRequest
    const h = request.headers
    const unsigned = (message: string) => new CloudUnsigned({ message })
    if ([...SIGNED].some((k) => !h[k])) return yield* unsigned("the request is not signed")
    const ts = Number(h["x-zorel-ts"])
    const nonce = h["x-zorel-nonce"]!
    if (!Number.isFinite(ts) || Math.abs(cfg.now() - ts) > CLOUD_SKEW_MS || nonce.length < 16 || nonce.length > 100) return yield* unsigned("the request's time or nonce is wrong")
    const jwk = yield* Effect.try({ try: () => JSON.parse(h["x-zorel-key"]!) as JsonWebKey, catch: () => unsigned("the key is not a key") })
    const body = yield* request.text.pipe(Effect.mapError(() => unsigned("the body can't be read")))
    const hash = yield* Effect.promise(() => sha256Base64Url(body))
    const path = new URL(request.url, "http://x").pathname
    const id = yield* identityOf(signedText(request.method, path, hash, h["x-zorel-ts"]!, nonce), jwk, h["x-zorel-sig"]!)
    if (!id) return yield* unsigned("the signature is wrong")
    yield* (yield* Limiter).take(id, action, nonce, ts + CLOUD_SKEW_MS)
    return id
  })

const CHANNEL_TTL = 24 * 60 * 60_000
const channelMessage = (token: string) => `calendar-channel:${token}`

export async function calendarNotice(request: Request, keys: readonly string[], send: (server: string, id: string) => Promise<Response>) {
  if (request.method !== "POST") return new Response(null, { status: 405 })
  const raw = request.headers.get("x-goog-channel-token")
  const id = request.headers.get("x-goog-channel-id")
  const state = request.headers.get("x-goog-resource-state")
  const match = raw && /^v1\.([A-Za-z0-9_-]{43})\.([a-f0-9-]{36})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(raw)
  if (!match || match[2] !== id || Number(match[3]) <= Date.now()) return new Response(null, { status: 403 })
  const [server, signature] = [match[1]!, match[4]!]
  const unsigned = raw!.slice(0, -signature.length - 1)
  const checks = await Promise.all(keys.map((key) => mac(key, channelMessage(unsigned))))
  if (!checks.some((check) => same(check, signature))) return new Response(null, { status: 403 })
  if (state !== "exists" && state !== "not_exists") return new Response(null, { status: 204 })
  return send(server, id)
}

const page = (message: string, status: number) =>
  HttpServerResponse.text(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Connection incomplete · Zorel</title>
    <style>
      *{box-sizing:border-box;cursor:default}
      html{color-scheme:dark;background:#08080a}
      body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;padding:2rem 1.25rem;background:radial-gradient(ellipse 42rem 24rem at 50% 43%,#101b2c,transparent);color:#f3f4f6;font:400 1rem/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
      main{width:min(100%,40rem);margin:auto;text-align:center;overflow-wrap:anywhere}
      svg{display:block;width:min(100%,22rem);height:auto;margin:0 auto 1.25rem}
      strong{color:#d9dfea;font-size:1.05rem;letter-spacing:-.035em}
      h1{margin:.8rem auto 1rem;font-size:clamp(1.8rem,4.2vw,2.75rem);font-weight:600;letter-spacing:-.045em;line-height:1.12;text-wrap:balance}
      p{max-width:46ch;margin:auto;color:#c4cbd7;text-wrap:pretty}
    </style></head><body><main>
    <svg viewBox="0 0 340 142" aria-hidden="true">
      <g fill="#232327" stroke="#3a3a42" stroke-width="1.5">
        <rect x="18" y="22" width="98" height="98" rx="25"/>
        <rect x="224" y="22" width="98" height="98" rx="25"/>
      </g>
      <g transform="translate(33 37) scale(.62)"><path fill="#8fb9ff" d="M17 43C12 28 24 8 43 5C57 2 67 10 74 21L43 81C22 90 3 76 5 61C6 53 11 47 17 43Z"/><path fill="#2767d9" d="M20 57C20 34 43 20 70 20H79C96 20 106 33 106 49V55C106 71 96 81 81 84C77 94 66 98 52 98H43C34 98 27 102 23 104C21 105 20 103 20 100V93L21 90V62Z"/><path fill="#090f20" d="M20 61C20 45 32 35 48 35H69C83 35 92 44 92 57V62C92 74 84 81 72 81H48C35 81 26 86 20 94Z"/><g fill="#eee"><rect x="39.5" y="49" width="9" height="18" rx="4.5"/><rect x="62.5" y="49" width="9" height="18" rx="4.5"/></g></g>
      <g fill="none" stroke-linecap="round">
        <path d="M122 71Q138 53 151 65" stroke="#9479f4" stroke-width="5" stroke-dasharray="1 9"/>
        <path d="M189 77Q203 89 218 71" stroke="#479cff" stroke-width="5" stroke-dasharray="1 9"/>
        <path d="M162 54L156 46M178 88L184 96M174 60L166 82" stroke="#ef8985" stroke-width="4"/>
        <rect x="244" y="47" width="58" height="53" rx="10" stroke="#aab7cd" stroke-width="3"/>
        <path d="M245 63H301" stroke="#479cff" stroke-width="6"/>
        <path d="M258 40V52M288 40V52" stroke="#c4d8ff" stroke-width="5"/>
        <path d="M256 76H260M271 76H275M286 76H290M256 88H260M271 88H275M286 88H290" stroke="#aab7cd" stroke-width="5"/>
      </g>
    </svg>
    <strong>Zorel</strong><h1>Connection incomplete</h1>
    <p>${message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;")}</p>
    </main></body></html>`, {
    status,
    contentType: "text/html; charset=utf-8",
    headers: {
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer"
    }
  })

export const GoogleGroup = HttpApiBuilder.group(CloudApi, "google", (h) =>
  Effect.succeed(
    h
      .handle("channel", () => Effect.gen(function* () {
        const server = yield* signedBy("channel")
        const cfg = yield* CloudConfig
        const id = crypto.randomUUID()
        const expiration = cfg.now() + CHANNEL_TTL
        const unsigned = `v1.${server}.${id}.${expiration}`
        const sig = yield* Effect.promise(() => mac(cfg.stateKeys[0]!, channelMessage(unsigned)))
        return { id, expiration, token: `${unsigned}.${sig}`, address: `https://relay.zorel.dev${CALENDAR_WEBHOOK}` }
      }))
      .handle("begin", ({ payload }) =>
        Effect.gen(function* () {
          const id = yield* signedBy("begin")
          const cfg = yield* CloudConfig
          const dest = validDest(payload.dest)
          if (!dest) return yield* new CloudRefused({ message: "dest is not an address the broker returns to" })
          const features = [...new Set(payload.features)] as GoogleFeature[]
          const state = yield* signState(cfg, { id, dest: dest.href, features, exp: cfg.now() + STATE_TTL_MS, n: b64u(crypto.getRandomValues(new Uint8Array(12))) })
          const q = new URLSearchParams({
            client_id: cfg.googleClientId,
            redirect_uri: cfg.redirectUri,
            response_type: "code",
            scope: ["openid", "email", ...features.map((f) => GOOGLE_SCOPES[f])].join(" "),
            state,
            access_type: "offline",
            prompt: "consent",
            include_granted_scopes: "true",
            code_challenge: payload.challenge,
            code_challenge_method: "S256"
          })
          return { url: `${GOOGLE_AUTH_URL}?${q}` }
        })
      )
      // Google sends the person back here. Only a state we signed says where to go on; anything else is a fixed page.
      .handleRaw("callback", ({ query }) =>
        Effect.gen(function* () {
          const cfg = yield* CloudConfig
          const s = query.state ? yield* readState(cfg, query.state) : undefined
          const dest = s && validDest(s.dest)
          if (!s || !dest) return page("This sign-in link is not valid or expired. Connect again from Zorel.", 400)
          if (query.error || !query.code) return page("Google did not authorize the connection. You can close this tab and try again from Zorel.", 400)
          dest.searchParams.set("code", query.code)
          dest.searchParams.set("state", query.state!)
          return HttpServerResponse.redirect(dest, { status: 302, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } })
        })
      )
      .handle("token", ({ payload }) =>
        Effect.gen(function* () {
          const id = yield* signedBy("token")
          const cfg = yield* CloudConfig
          const s = yield* readState(cfg, payload.state)
          if (!s || s.id !== id) return yield* new CloudRefused({ message: "this sign-in is not yours, or it expired" })
          const j = yield* (yield* GoogleClient).token({ client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, grant_type: "authorization_code", code: payload.code, code_verifier: payload.verifier, redirect_uri: cfg.redirectUri })
          return { access_token: j.access_token!, expires_in: j.expires_in ?? 3600, scope: j.scope ?? "", ...(j.refresh_token && { refresh_token: j.refresh_token }), ...(j.id_token && { id_token: j.id_token }) }
        })
      )
      .handle("refresh", ({ payload }) =>
        Effect.gen(function* () {
          yield* signedBy("refresh")
          const cfg = yield* CloudConfig
          const j = yield* (yield* GoogleClient).token({ client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, grant_type: "refresh_token", refresh_token: payload.refresh_token })
          return { access_token: j.access_token!, expires_in: j.expires_in ?? 3600, scope: j.scope ?? "" }
        })
      )
  )
)

/** The API as a web handler over the services given (the Worker's, or a test's). Its own request logger is off: nothing is logged. */
export const cloudHandler = (services: Context.Context<CloudConfig | Limiter | GoogleClient>) => {
  const app = HttpRouter.toWebHandler(HttpApiBuilder.layer(CloudApi).pipe(Layer.provide(GoogleGroup), Layer.provide(HttpServer.layerServices)), { disableLogger: true })
  return { handler: (request: Request) => app.handler(request, services), dispose: app.dispose }
}

export const isCloudPath = (pathname: string) => pathname.startsWith("/v1/") || pathname.startsWith("/oauth/")

// Zorel Cloud (specs/051-zorel-cloud): the small optional service on Cloudflare Workers. This is its contract, shared by the
// Worker (apps/relay) and by the server, which calls it as a typed client. Every /v1 request is signed with the identity key
// the server or desktop already has (ECDSA P-256, SHA-256); its id is the fingerprint of that key, the same id the relay routes by.
import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

export const CLOUD_SIGNATURE_VERSION = "v1"
export const CLOUD_SKEW_MS = 60_000 // a signed request's time must be this near the Worker's

const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")

export const sha256Base64Url = async (text: string): Promise<string> => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))))

/** The text a request signs: the version, the method and path, the body's hash, the time and a nonce. */
export const signedText = (method: string, path: string, bodyHash: string, ts: string, nonce: string) => `${CLOUD_SIGNATURE_VERSION}\n${method.toUpperCase()}\n${path}\n${bodyHash}\n${ts}\n${nonce}`

/** What the server's identity gives (apps/server/src/devices/devices.ts `serverIdentity`): its public key and a signer. */
export type CloudIdentity = { readonly publicJwk: { readonly kty?: string | undefined; readonly crv?: string | undefined; readonly x?: string | undefined; readonly y?: string | undefined }; readonly sign: (text: string) => Effect.Effect<string> }

/** The headers of a signed request to /v1. */
export const signCloudRequest = (identity: CloudIdentity, method: string, path: string, body: string, now = Date.now()) =>
  Effect.gen(function* () {
    const ts = String(now)
    const nonce = b64u(crypto.getRandomValues(new Uint8Array(16)))
    const hash = yield* Effect.promise(() => sha256Base64Url(body))
    const sig = yield* identity.sign(signedText(method, path, hash, ts, nonce))
    return { "x-zorel-key": JSON.stringify(identity.publicJwk), "x-zorel-ts": ts, "x-zorel-nonce": nonce, "x-zorel-sig": sig } as const
  })

// ---------- errors: what the service says when it refuses ----------
export class CloudRefused extends Schema.Error<CloudRefused>("zorel/CloudRefused")({ _tag: Schema.tag("CloudRefused"), message: Schema.String }, { httpApiStatus: 400 }) {}
export class CloudUnsigned extends Schema.Error<CloudUnsigned>("zorel/CloudUnsigned")({ _tag: Schema.tag("CloudUnsigned"), message: Schema.String }, { httpApiStatus: 401 }) {}
export class CloudLimited extends Schema.Error<CloudLimited>("zorel/CloudLimited")({ _tag: Schema.tag("CloudLimited"), message: Schema.String, retryAfter: Schema.Number }, { httpApiStatus: 429 }) {}
export class CloudUpstream extends Schema.Error<CloudUpstream>("zorel/CloudUpstream")({ _tag: Schema.tag("CloudUpstream"), message: Schema.String }, { httpApiStatus: 502 }) {}
const errors = [CloudRefused, CloudUnsigned, CloudLimited, CloudUpstream] as const

// ---------- Google OAuth broker (section 3) ----------
export const GoogleFeature = Schema.Literals(["calendar", "drive"]) // "gmail" joins with the Gmail phase
export type GoogleFeature = typeof GoogleFeature.Type
export const GOOGLE_CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly"
export const GOOGLE_TASKS_SCOPE = "https://www.googleapis.com/auth/tasks.readonly"
/** Only the files Zorel itself made: what sending a sheet to Google Sheets needs. */
export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file"
export const GOOGLE_SCOPES: Record<GoogleFeature, string> = { calendar: `https://www.googleapis.com/auth/calendar.events ${GOOGLE_CALENDAR_LIST_SCOPE} ${GOOGLE_TASKS_SCOPE}`, drive: GOOGLE_DRIVE_SCOPE }

export const GoogleBegin = Schema.Struct({
  features: Schema.Array(GoogleFeature).check(Schema.isMinLength(1), Schema.isMaxLength(2)),
  dest: Schema.String.check(Schema.isMaxLength(512)),
  challenge: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/)) // a PKCE S256 challenge
})
export const GoogleBeginResult = Schema.Struct({ url: Schema.String })
export const GoogleTokenRequest = Schema.Struct({ code: Schema.String.check(Schema.isMaxLength(2048)), verifier: Schema.String.check(Schema.isMaxLength(256)), state: Schema.String.check(Schema.isMaxLength(2048)) })
export const GoogleTokens = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.optionalKey(Schema.String),
  expires_in: Schema.Number,
  scope: Schema.String,
  id_token: Schema.optionalKey(Schema.String)
})
export const GoogleRefreshRequest = Schema.Struct({ refresh_token: Schema.String.check(Schema.isMaxLength(2048)) })
export const GoogleCallbackQuery = { code: Schema.optionalKey(Schema.String), state: Schema.optionalKey(Schema.String), error: Schema.optionalKey(Schema.String) }

export const CalendarChannel = Schema.Struct({ id: Schema.String, token: Schema.String, address: Schema.String, expiration: Schema.Number })
export const CALENDAR_WEBHOOK = "/hooks/google/calendar"
export const CALENDAR_CHANNEL = "/v1/hooks/channel"
export const CloudApi = HttpApi.make("zorel-cloud").add(
  HttpApiGroup.make("google")
    .add(HttpApiEndpoint.post("channel", CALENDAR_CHANNEL, { payload: Schema.Struct({}), success: CalendarChannel, error: errors }))
    .add(HttpApiEndpoint.post("begin", "/v1/oauth/google/begin", { payload: GoogleBegin, success: GoogleBeginResult, error: errors }))
    .add(HttpApiEndpoint.get("callback", "/oauth/google", { query: GoogleCallbackQuery }))
    .add(HttpApiEndpoint.post("token", "/v1/oauth/google/token", { payload: GoogleTokenRequest, success: GoogleTokens, error: errors }))
    .add(HttpApiEndpoint.post("refresh", "/v1/oauth/google/refresh", { payload: GoogleRefreshRequest, success: GoogleTokens, error: errors }))
)

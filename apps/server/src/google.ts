// Spec 032: Google Calendar through Zorel's own Google OAuth app (no connector). Each person signs in with their own
// Google account (authorization code + PKCE, state checked); the tokens live in the secrets (keychain or file vault),
// one set per person under `google-calendar:<person>`, refreshed with the refresh_token. The agenda reads and writes
// Calendar API v3 directly. Locally the Desktop client is used (loopback redirect); a team server (a public origin)
// uses the Web client. The desktop app is built with Zorel's own Desktop client, so Connect just works there; whoever
// hosts a server brings their own client, and anyone can use theirs instead of Zorel's.
import { createHash, randomBytes } from "node:crypto"
import type { MeetingPatch } from "@zorel/contracts"
import { Clock, Context, Data, Effect, Layer, Schema, Semaphore } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"
import { toItem, zone } from "./agenda-event"
import { CloudBroker } from "./cloud"
import { GOOGLE_CLIENT_KEY, googleKey, Secrets, type SecretStore } from "./secrets"

const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/calendar.events"
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const CALENDAR = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
export const GOOGLE_CALLBACK = "/api/oauth/google/callback"

// `client`: the Google client that issued the tokens; another one can't refresh them.
type Stored = { client?: string; access_token: string; refresh_token?: string; expires_at: number; email: string | null }

type Client = { id: string; secret?: string | undefined; redirect: string; fromEnv: boolean; cloud?: true }
// The id Stored.client carries for tokens Zorel Cloud's broker got (specs/051-zorel-cloud): another client can't refresh them.
export const CLOUD_CLIENT = "cloud"
// The client the person (or a team server's admin) pasted in the app (spec 032), kept in the secrets; one per Zorel.
type Pasted = { id: string; secret?: string }
const pastedOf = (secrets: SecretStore): Pasted | undefined => {
  try {
    const p = JSON.parse(secrets.get(GOOGLE_CLIENT_KEY) ?? "null") as Pasted | null
    return p?.id ? p : undefined
  } catch {
    return undefined
  }
}
const googleOrigin = (env: Record<string, string | undefined> = process.env) => env.ZOREL_ORIGIN ?? "http://127.0.0.1:4317"
const googleRedirect = (env: Record<string, string | undefined> = process.env) => `${googleOrigin(env)}${GOOGLE_CALLBACK}`
// Zorel's own Desktop client, written into the desktop app's engine when it is built (scripts/server.ts); a server's build
// has none. Google doesn't treat a Desktop client's secret as confidential: PKCE is what protects the sign-in.
const ZOREL_CLIENT = { id: process.env.ZOREL_GOOGLE_CLIENT_ID, secret: process.env.ZOREL_GOOGLE_CLIENT_SECRET }
// The pasted client first. Else, on a loopback origin, the environment's Desktop client or Zorel's own (Google accepts any
// loopback port); on a public origin only the environment's Web client: Google sends people back to registered addresses only.
// With none of those, Zorel Cloud's broker (unless the person opted out).
export function googleClient(env: Record<string, string | undefined> = process.env, secrets?: SecretStore, own: { id?: string | undefined; secret?: string | undefined } = ZOREL_CLIENT, cloud = false): Client | undefined {
  const redirect = googleRedirect(env)
  const pasted = secrets && pastedOf(secrets)
  if (pasted) return { id: pasted.id, secret: pasted.secret || undefined, redirect, fromEnv: false }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(googleOrigin(env)).hostname)
  const desktop = env.ZOREL_GOOGLE_CLIENT_ID ? { id: env.ZOREL_GOOGLE_CLIENT_ID, secret: env.ZOREL_GOOGLE_CLIENT_SECRET } : own
  const { id, secret } = loopback ? desktop : { id: env.ZOREL_GOOGLE_WEB_CLIENT_ID, secret: env.ZOREL_GOOGLE_WEB_CLIENT_SECRET }
  if (id?.trim()) return { id: id.trim(), secret: secret?.trim() || undefined, redirect, fromEnv: true }
  return cloud ? { id: CLOUD_CLIENT, redirect, fromEnv: false, cloud: true } : undefined // nothing of theirs or built in: the broker, unless they opted out
}

const emailOf = (idToken: unknown): string | null => {
  if (typeof idToken !== "string") return null
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: unknown }
    return typeof claims.email === "string" ? claims.email : null
  } catch {
    return null
  }
}

const PENDING_MS = 10 * 60_000

/** What the calendar couldn't do, in Google's own words when it has any. */
export class CalendarFailed extends Data.TaggedError("CalendarFailed")<{ readonly message: string }> {}
const failed = (message: string) => new CalendarFailed({ message })

const Token = Schema.Struct({
  access_token: Schema.optional(Schema.String),
  refresh_token: Schema.optional(Schema.String),
  expires_in: Schema.optional(Schema.Number),
  id_token: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  error_description: Schema.optional(Schema.String)
})
const Events = Schema.Struct({ items: Schema.optional(Schema.Array(Schema.Unknown)) })
const Refusal = Schema.Struct({ error: Schema.Struct({ message: Schema.String }) })

export const makeGoogleCalendar = (env: Record<string, string | undefined> = process.env, cloud?: Context.Service.Shape<typeof CloudBroker>) =>
  Effect.gen(function* () {
    const secrets = yield* Secrets
    const http = yield* HttpClient.HttpClient
    const client = () => googleClient(env, secrets, undefined, cloud?.enabled() ?? false)
    // state → the person signing in and their PKCE verifier, for sign-ins started and not yet finished.
    const pending = new Map<string, { personId: string; verifier: string; redirect: string; at: number }>()

    // Tokens another client issued read as not connected: the person connects again with the one in use now.
    const read = (personId: string): Stored | undefined => {
      try {
        const s = JSON.parse(secrets.get(googleKey(personId)) ?? "null") as Stored | null
        return s?.access_token && (!s.client || s.client === client()?.id) ? s : undefined
      } catch {
        return undefined
      }
    }
    const save = (personId: string, s: Stored) => secrets.set(googleKey(personId), JSON.stringify(s))

    // An answer's body in the shape asked for; undefined when it has another (an error page, nothing).
    const bodyAs = <A>(res: HttpClientResponse.HttpClientResponse, shape: Schema.Codec<A, unknown>) => Effect.orElseSucceed(Effect.flatMap(res.json, Schema.decodeUnknownEffect(shape)), () => undefined)
    const send = (request: HttpClientRequest.HttpClientRequest) => http.execute(request).pipe(Effect.timeout("30 seconds"), Effect.mapError((e) => failed(e.message)))

    // Google sends a refresh_token only on the first consent; a refresh keeps the one already stored.
    const token = Effect.fnUntraced(function* (body: Record<string, string>, before?: Stored, state?: string) {
      const c = client()
      if (!c) return yield* failed("Google Calendar isn't configured on this Zorel.")
      let j: typeof Token.Type | undefined
      if (c.cloud && cloud) {
        // Through Zorel Cloud: it adds its client's secret; the tokens come back here and are kept here, in the secrets.
        const asked = body.grant_type === "refresh_token" ? cloud.refresh({ refresh_token: body.refresh_token ?? "" }) : cloud.token({ code: body.code ?? "", verifier: body.code_verifier ?? "", state: state ?? "" })
        j = yield* Effect.mapError(asked, (e) => failed(e.message))
      } else {
        const res = yield* send(HttpClientRequest.post(TOKEN_URL).pipe(HttpClientRequest.bodyUrlParams({ client_id: c.id, ...(c.secret && { client_secret: c.secret }), ...body })))
        j = yield* bodyAs(res, Token)
        if (res.status >= 300 || !j?.access_token) return yield* failed(j?.error_description ?? j?.error ?? `Google answered ${res.status}`)
      }
      if (!j?.access_token) return yield* failed("Google sent no access token.")
      const refresh = j.refresh_token ?? before?.refresh_token
      const now = yield* Clock.currentTimeMillis
      return { client: c.id, access_token: j.access_token, ...(refresh && { refresh_token: refresh }), expires_at: now + (j.expires_in ?? 3600) * 1000, email: emailOf(j.id_token) ?? before?.email ?? null } satisfies Stored
    })

    // A working access token: refreshed a minute before it expires, once for all who ask meanwhile.
    const refreshing = yield* Semaphore.make(1)
    const access = Effect.fnUntraced(function* (personId: string) {
      if (cloud) yield* cloud.sync
      const s = read(personId)
      if (!s) return yield* failed("Google Calendar isn't connected.")
      if (s.expires_at - 60_000 > (yield* Clock.currentTimeMillis)) return s.access_token
      if (!s.refresh_token) return yield* failed("Google Calendar sign-in expired. Connect again.")
      const next = yield* token({ grant_type: "refresh_token", refresh_token: s.refresh_token }, s)
      yield* save(personId, next)
      return next.access_token
    }, Semaphore.withPermit(refreshing))

    const api = Effect.fnUntraced(function* (personId: string, request: HttpClientRequest.HttpClientRequest) {
      const res = yield* send(HttpClientRequest.bearerToken(request, yield* access(personId)))
      if (res.status < 300) return res
      return yield* failed((yield* bodyAs(res, Refusal))?.error.message ?? `Google Calendar answered ${res.status}`)
    })

    const eventBody = (m: MeetingPatch) => ({
      ...(m.title !== undefined && { summary: m.title }),
      ...(m.start !== undefined && { start: { dateTime: new Date(m.start).toISOString(), timeZone: zone() } }),
      ...(m.end !== undefined && { end: { dateTime: new Date(m.end).toISOString(), timeZone: zone() } }),
      ...(m.people !== undefined && { attendees: m.people.map((email) => ({ email })) }),
      ...(m.link !== undefined && { location: m.link })
    })

    // The connected account's e-mail ("" when Google sent none); undefined when not connected.
    const account = (personId: string): string | undefined => {
      const s = read(personId)
      return s ? (s.email ?? "") : undefined
    }

    return {
      account,
      configured: () => !!client(),
      /** What the settings show: never the secret. */
      clientInfo: () => {
        const c = client()
        return { configured: !!c, clientId: c?.id ?? null, redirectUri: c?.redirect ?? googleRedirect(env), fromEnv: c?.fromEnv ?? false, cloud: c?.cloud === true }
      },
      setClient: (id: string, secret?: string) => secrets.set(GOOGLE_CLIENT_KEY, JSON.stringify({ id: id.trim(), ...(secret?.trim() && { secret: secret.trim() }) })),
      clearClient: secrets.set(GOOGLE_CLIENT_KEY, ""),
      /** What the app shows for a person: is it set up, are they connected, with which e-mail. */
      status: (personId: string) => {
        const email = account(personId)
        return { configured: !!client(), connected: email !== undefined, email: email || null }
      },
      /** Where the person agrees, with a state only this sign-in has. */
      start: Effect.fn("google.start")(function* (personId: string) {
        if (cloud) yield* cloud.sync
        const c = client()
        if (!c) return yield* failed("Google Calendar isn't configured on this Zorel: add your Google client in Settings › Connectors.")
        const now = yield* Clock.currentTimeMillis
        for (const [k, p] of pending) if (now - p.at > PENDING_MS) pending.delete(k)
        const verifier = randomBytes(32).toString("base64url")
        const challenge = createHash("sha256").update(verifier).digest("base64url")
        if (c.cloud && cloud) {
          // Zorel Cloud makes the address and signs the state; Google sends the person back to it, and it on to this server.
          const url = yield* Effect.mapError(cloud.begin({ features: ["calendar"], dest: c.redirect, challenge }), (e) => failed(e.message))
          const state = new URL(url).searchParams.get("state")
          if (!state) return yield* failed("Zorel Cloud sent no sign-in address.")
          pending.set(state, { personId, verifier, redirect: c.redirect, at: now })
          return url
        }
        const state = randomBytes(16).toString("base64url")
        pending.set(state, { personId, verifier, redirect: c.redirect, at: now })
        const q = new URLSearchParams({
          client_id: c.id, redirect_uri: c.redirect, response_type: "code", scope: GOOGLE_SCOPES, state, access_type: "offline", prompt: "consent",
          code_challenge: challenge, code_challenge_method: "S256"
        })
        return `${AUTH_URL}?${q}`
      }),
      startedBy: (state: string): string | undefined => pending.get(state)?.personId,
      /** Google sent the person back: check the state, exchange the code. Whose account it is. */
      finish: Effect.fn("google.finish")(function* (state: string, code: string) {
        if (cloud) yield* cloud.sync
        const p = pending.get(state)
        pending.delete(state)
        if (!p || (yield* Clock.currentTimeMillis) - p.at > PENDING_MS) return yield* failed("This sign-in link expired or was already used. Connect again from Zorel.")
        const s = yield* token({ grant_type: "authorization_code", code, code_verifier: p.verifier, redirect_uri: p.redirect }, read(p.personId), state)
        yield* save(p.personId, s)
        return { personId: p.personId, email: s.email }
      }),
      disconnect: (personId: string) => secrets.set(googleKey(personId), ""),
      list: Effect.fn("google.list")(function* (personId: string, from: number, to: number) {
        const urlParams = { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: "true", orderBy: "startTime", timeZone: zone(), maxResults: "250" }
        const res = yield* api(personId, HttpClientRequest.get(CALENDAR, { urlParams }))
        return ((yield* bodyAs(res, Events))?.items ?? []).flatMap((e) => toItem(e) ?? [])
      }),
      write: Effect.fn("google.write")(function* (personId: string, m: MeetingPatch, eventId?: string) {
        const request = eventId === undefined ? HttpClientRequest.post(CALENDAR) : HttpClientRequest.patch(`${CALENDAR}/${encodeURIComponent(eventId)}`)
        const res = yield* api(personId, HttpClientRequest.bodyJsonUnsafe(request, eventBody(m)))
        return toItem(yield* bodyAs(res, Schema.Unknown)) ?? (yield* failed("Google Calendar didn't return the event."))
      })
    } as const
  })

/** Google Calendar, one for the server: the routes and the callback share the sign-ins under way. */
export class GoogleCalendar extends Context.Service<GoogleCalendar, Effect.Success<ReturnType<typeof makeGoogleCalendar>>>()("GoogleCalendar") {
  // With Zorel Cloud's client inside: used only when the person has not opted out and has no client of their own (specs/051-zorel-cloud).
  static layer = Layer.effect(GoogleCalendar, Effect.gen(function* () { return yield* makeGoogleCalendar(process.env, yield* CloudBroker) })).pipe(Layer.provide([FetchHttpClient.layer, Layer.provide(CloudBroker.layer, FetchHttpClient.layer)]))
}

// Spec 032: Google Calendar through Zorel's own Google OAuth app (no connector). Each person signs in with their own
// Google account (authorization code + PKCE, state checked); the tokens live in the secrets (keychain or file vault),
// one set per person under `google-calendar:<person>`, refreshed with the refresh_token. The agenda reads and writes
// Calendar API v3 directly. Locally the Desktop client is used (loopback redirect); a team server (a public origin)
// uses the Web client. Nothing here runs without ZOREL_GOOGLE_CLIENT_ID (or the Web pair on a server).
import { createHash, randomBytes } from "node:crypto"
import type { AgendaItem, MeetingPatch } from "@zorel/contracts"
import { toItem, zone } from "./agenda.ts"
import type { SecretStore } from "./secrets.ts"

const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/calendar.events"
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const CALENDAR = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
export const GOOGLE_CALLBACK = "/api/oauth/google/callback"

export const googleKey = (personId: string) => `google-calendar:${personId}`
type Stored = { access_token: string; refresh_token?: string; expires_at: number; email: string | null }

type Client = { id: string; secret?: string | undefined; redirect: string; fromEnv: boolean }
// The client the person (or a team server's admin) pasted in the app (spec 032), kept in the secrets; one per Zorel.
export const GOOGLE_CLIENT_KEY = "google-client"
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
// The pasted client first; else the environment (a dev override): loopback origin → the Desktop client (Google
// accepts any loopback port), a public origin → the Web client.
export function googleClient(env: Record<string, string | undefined> = process.env, secrets?: SecretStore): Client | undefined {
  const redirect = googleRedirect(env)
  const pasted = secrets && pastedOf(secrets)
  if (pasted) return { id: pasted.id, secret: pasted.secret || undefined, redirect, fromEnv: false }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(googleOrigin(env)).hostname)
  const id = (loopback ? env.ZOREL_GOOGLE_CLIENT_ID : env.ZOREL_GOOGLE_WEB_CLIENT_ID)?.trim()
  if (!id) return undefined
  const secret = (loopback ? env.ZOREL_GOOGLE_CLIENT_SECRET : env.ZOREL_GOOGLE_WEB_CLIENT_SECRET)?.trim() || undefined
  return { id, secret, redirect, fromEnv: true }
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

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
const PENDING_MS = 10 * 60_000

export function googleCalendar(secrets: SecretStore, opts: { fetch?: Fetch; env?: Record<string, string | undefined>; now?: () => number } = {}) {
  const f = opts.fetch ?? ((url, init) => fetch(url, init))
  const now = opts.now ?? Date.now
  const client = () => googleClient(opts.env, secrets)
  // state → the person signing in and their PKCE verifier, for sign-ins started and not yet finished.
  const pending = new Map<string, { personId: string; verifier: string; redirect: string; at: number }>()

  const read = (personId: string): Stored | undefined => {
    try {
      const s = JSON.parse(secrets.get(googleKey(personId)) ?? "null") as Stored | null
      return s?.access_token ? s : undefined
    } catch {
      return undefined
    }
  }
  const save = (personId: string, s: Stored) => secrets.set(googleKey(personId), JSON.stringify(s))

  async function token(body: Record<string, string>): Promise<Record<string, unknown>> {
    const c = client()
    if (!c) throw new Error("Google Calendar isn't configured on this Zorel.")
    const r = await f(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.id, ...(c.secret && { client_secret: c.secret }), ...body }) })
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok || typeof j.access_token !== "string") throw new Error(String(j.error_description ?? j.error ?? `Google answered ${r.status}`))
    return j
  }
  // Google sends a refresh_token only on the first consent; a refresh keeps the one already stored.
  const stored = (j: Record<string, unknown>, before?: Stored): Stored => {
    const refresh = typeof j.refresh_token === "string" ? j.refresh_token : before?.refresh_token
    return { access_token: j.access_token as string, ...(refresh && { refresh_token: refresh }), expires_at: now() + Number(j.expires_in ?? 3600) * 1000, email: emailOf(j.id_token) ?? before?.email ?? null }
  }

  // A working access token: refreshed a minute before it expires.
  async function access(personId: string): Promise<string> {
    const s = read(personId)
    if (!s) throw new Error("Google Calendar isn't connected.")
    if (s.expires_at - 60_000 > now()) return s.access_token
    if (!s.refresh_token) throw new Error("Google Calendar sign-in expired. Connect again.")
    const next = stored(await token({ grant_type: "refresh_token", refresh_token: s.refresh_token }), s)
    await save(personId, next)
    return next.access_token
  }

  async function api(personId: string, url: string, init: RequestInit = {}): Promise<unknown> {
    const r = await f(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await access(personId)}`, "content-type": "application/json" } })
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } }
    if (!r.ok) throw new Error(j.error?.message ?? `Google Calendar answered ${r.status}`)
    return j
  }

  const eventBody = (m: MeetingPatch) => ({
    ...(m.title !== undefined && { summary: m.title }),
    ...(m.start !== undefined && { start: { dateTime: new Date(m.start).toISOString(), timeZone: zone() } }),
    ...(m.end !== undefined && { end: { dateTime: new Date(m.end).toISOString(), timeZone: zone() } }),
    ...(m.people !== undefined && { attendees: m.people.map((email) => ({ email })) }),
    ...(m.link !== undefined && { location: m.link })
  })

  return {
    configured: () => !!client(),
    // What the settings show: never the secret.
    clientInfo: () => {
      const c = client()
      return { configured: !!c, clientId: c?.id ?? null, redirectUri: c?.redirect ?? googleRedirect(opts.env), fromEnv: c?.fromEnv ?? false }
    },
    setClient: (id: string, secret?: string) => secrets.set(GOOGLE_CLIENT_KEY, JSON.stringify({ id: id.trim(), ...(secret?.trim() && { secret: secret.trim() }) })),
    clearClient: () => secrets.set(GOOGLE_CLIENT_KEY, ""),
    // The connected account's e-mail ("" when Google sent none); undefined when not connected.
    account: (personId: string): string | undefined => {
      const s = read(personId)
      return s ? (s.email ?? "") : undefined
    },
    // What the app shows for a person: is it set up, are they connected, with which e-mail.
    status(personId: string) {
      const email = this.account(personId)
      return { configured: !!client(), connected: email !== undefined, email: email || null }
    },
    start(personId: string): string {
      const c = client()
      if (!c) throw new Error("Google Calendar isn't configured on this Zorel: add your Google client in Settings › Connectors.")
      for (const [k, p] of pending) if (now() - p.at > PENDING_MS) pending.delete(k)
      const state = randomBytes(16).toString("base64url")
      const verifier = randomBytes(32).toString("base64url")
      pending.set(state, { personId, verifier, redirect: c.redirect, at: now() })
      const q = new URLSearchParams({
        client_id: c.id, redirect_uri: c.redirect, response_type: "code", scope: GOOGLE_SCOPES, state, access_type: "offline", prompt: "consent",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256"
      })
      return `${AUTH_URL}?${q}`
    },
    startedBy: (state: string): string | undefined => pending.get(state)?.personId,
    // Google sent the person back: check the state, exchange the code. Returns whose account it is.
    async finish(state: string, code: string): Promise<{ personId: string; email: string | null }> {
      const p = pending.get(state)
      pending.delete(state)
      if (!p || now() - p.at > PENDING_MS) throw new Error("This sign-in link expired or was already used. Connect again from Zorel.")
      const s = stored(await token({ grant_type: "authorization_code", code, code_verifier: p.verifier, redirect_uri: p.redirect }), read(p.personId))
      await save(p.personId, s)
      return { personId: p.personId, email: s.email }
    },
    disconnect: (personId: string) => secrets.set(googleKey(personId), ""),
    async list(personId: string, from: number, to: number): Promise<AgendaItem[]> {
      const q = new URLSearchParams({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: "true", orderBy: "startTime", timeZone: zone(), maxResults: "250" })
      const j = (await api(personId, `${CALENDAR}?${q}`)) as { items?: unknown[] }
      return (j.items ?? []).flatMap((e) => toItem(e) ?? [])
    },
    async write(personId: string, m: MeetingPatch, eventId?: string): Promise<AgendaItem> {
      const url = eventId === undefined ? CALENDAR : `${CALENDAR}/${encodeURIComponent(eventId)}`
      const j = await api(personId, url, { method: eventId === undefined ? "POST" : "PATCH", body: JSON.stringify(eventBody(m)) })
      const item = toItem(j)
      if (!item) throw new Error("Google Calendar didn't return the event.")
      return item
    }
  }
}
export type GoogleCalendar = ReturnType<typeof googleCalendar>

// One per secret store, so the agenda's connect and the callback share the pending sign-ins.
const instances = new WeakMap<SecretStore, GoogleCalendar>()
export const googleFor = (secrets: SecretStore): GoogleCalendar => {
  const kept = instances.get(secrets)
  if (kept) return kept
  const g = googleCalendar(secrets)
  instances.set(secrets, g)
  return g
}

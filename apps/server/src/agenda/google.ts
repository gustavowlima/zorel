// Spec 032: Google Calendar through Zorel's own Google OAuth app (no connector). Each person signs in with their own
// Google account (authorization code + PKCE, state checked); the tokens live in the secrets (keychain or file vault),
// one set per person under `google-calendar:<person>`, refreshed with the refresh_token. The agenda reads and writes
// Calendar API v3 directly. Locally the Desktop client is used (loopback redirect); a team server (a public origin)
// uses the Web client. The desktop app is built with Zorel's own Desktop client, so Connect just works there; whoever
// hosts a server brings their own client, and anyone can use theirs instead of Zorel's.
import { createHash, randomBytes } from "node:crypto"
import { type CalendarChannel, GOOGLE_CALENDAR_LIST_SCOPE, GOOGLE_DRIVE_SCOPE, GOOGLE_SCOPES, GOOGLE_TASKS_SCOPE } from "@zorel/contracts/cloud"
import { meetingKey, type AgendaItem, type MeetingPatch, type NewMeeting, type StartMeetingNow, type MeetingConference } from "@zorel/contracts"
import { Clock, Context, Data, Effect, Layer, Schema, Semaphore } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"
import { dateOf, isObj, toItem, zone } from "./agenda-event"
import { CloudBroker } from "./cloud"
import { GOOGLE_CLIENT_KEY, googleKey, Secrets, type SecretStore } from "#server/secrets"

const OAUTH_SCOPE = `openid email ${GOOGLE_SCOPES.calendar}`
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const CALENDAR_API = "https://www.googleapis.com/calendar/v3"
const calendarEvents = (id: string) => `${CALENDAR_API}/calendars/${encodeURIComponent(id)}/events`
const CALENDAR = calendarEvents("primary")
const TASKS_API = "https://tasks.googleapis.com/tasks/v1"
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const DAY_MS = 86_400_000
export const GOOGLE_CALLBACK = "/api/oauth/google/callback"

// `client`: the Google client that issued the tokens; another one can't refresh them.
type Stored = { client?: string; access_token: string; refresh_token?: string; expires_at: number; email: string | null; scope?: string; connectionId?: string }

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
export class CalendarFailed extends Data.TaggedError("CalendarFailed")<{ readonly message: string; readonly reason?: "api_disabled" }> {}
const failed = (message: string) => new CalendarFailed({ message })

const Token = Schema.Struct({
  access_token: Schema.optional(Schema.String),
  refresh_token: Schema.optional(Schema.String),
  expires_in: Schema.optional(Schema.Number),
  id_token: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  error_description: Schema.optional(Schema.String)
})
const Events = Schema.Struct({ items: Schema.optional(Schema.Array(Schema.Unknown)), nextPageToken: Schema.optional(Schema.String) })
/** A secondary calendar's short id in event ids (`secondary:<key>:…`) and in the agenda's calendar picker. */
const keyOf = (calendarId: string) => createHash("sha256").update(calendarId).digest("base64url").slice(0, 16)
const HOLIDAY_CALENDAR = /#holiday@group\.v\.calendar\.google\.com$/
/** Holiday calendars overlap (e.g. "Holidays in Brazil" and a regional one): the same day shows once. Other calendars are kept whole. */
const dedupeHolidays = <T extends { title: string; start: number; end: number }>(reads: ReadonlyArray<ReadonlyArray<T> | null>, calendars: ReadonlyArray<{ id: string }>) => {
  const seen = new Set<string>()
  return reads.flatMap((items, index) => (items ?? []).filter((item) => {
    if (!HOLIDAY_CALENDAR.test(calendars[index]!.id)) return true
    const key = `${item.title}|${item.start}|${item.end}`
    return !seen.has(key) && !!seen.add(key)
  }))
}
const CalendarList = Schema.Struct({
  nextPageToken: Schema.optional(Schema.String),
  items: Schema.optional(Schema.Array(Schema.Struct({
    id: Schema.String,
    primary: Schema.optional(Schema.Boolean),
    selected: Schema.optional(Schema.Boolean),
    summary: Schema.optional(Schema.String),
    summaryOverride: Schema.optional(Schema.String)
  })))
})
const TaskLists = Schema.Struct({
  nextPageToken: Schema.optional(Schema.String),
  items: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })))
})
const Tasks = Schema.Struct({
  nextPageToken: Schema.optional(Schema.String),
  items: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, due: Schema.optional(Schema.String) })))
})
const ErrorReason = Schema.Struct({ reason: Schema.optional(Schema.String) })
const Refusal = Schema.Struct({ error: Schema.Struct({
  message: Schema.String,
  errors: Schema.optional(Schema.Array(ErrorReason)),
  details: Schema.optional(Schema.Array(ErrorReason))
}) })

export const makeGoogleCalendar = (env: Record<string, string | undefined> = process.env, cloud?: Context.Service.Shape<typeof CloudBroker>) =>
  Effect.gen(function* () {
    const secrets = yield* Secrets
    const http = yield* HttpClient.HttpClient
    const client = () => googleClient(env, secrets, undefined, cloud?.enabled() ?? false)
    // state → the person signing in and their PKCE verifier, for sign-ins started and not yet finished.
    const pending = new Map<string, { personId: string; verifier: string; redirect: string; at: number; generation: number }>()
    const disconnected = new Map<string, number>()
    const generationOf = (personId: string) => disconnected.get(personId) ?? 0
    const committing = yield* Semaphore.make(1)
    const stale = () => failed("This sign-in link expired or was already used. Connect again from Zorel.")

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
    const send = (request: HttpClientRequest.HttpClientRequest, seconds = 30) => http.execute(request).pipe(Effect.timeout(`${seconds} seconds`), Effect.mapError((e) => failed(e.message)))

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
      const refreshingToken = body.grant_type === "refresh_token"
      const email = emailOf(j.id_token) ?? (refreshingToken ? before?.email ?? null : null)
      const refresh = j.refresh_token ?? (refreshingToken || (email && email === before?.email) ? before?.refresh_token : undefined)
      const now = yield* Clock.currentTimeMillis
      const scope = j.scope ?? (refreshingToken ? before?.scope : undefined)
      return { ...(scope && { scope }), ...(before?.connectionId && { connectionId: before.connectionId }), client: c.id, access_token: j.access_token, ...(refresh && { refresh_token: refresh }), expires_at: now + (j.expires_in ?? 3600) * 1000, email } satisfies Stored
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
      return yield* Effect.gen(function* () {
        const active = read(personId)
        if (!active) return yield* failed("Google Calendar isn't connected.")
        if (active.connectionId !== s.connectionId) return active.access_token
        yield* save(personId, next)
        return next.access_token
      }).pipe(Semaphore.withPermit(committing))
    }, Semaphore.withPermit(refreshing))

    const api = Effect.fnUntraced(function* (personId: string, request: HttpClientRequest.HttpClientRequest, acceptConflict = false, seconds?: number) {
      const res = yield* send(HttpClientRequest.bearerToken(request, yield* access(personId)), seconds)
      if (res.status < 300 || (acceptConflict && res.status === 409)) return res
      const error = (yield* bodyAs(res, Refusal))?.error
      const disabled = res.status === 403 && (
        error?.details?.some(({ reason }) => reason === "SERVICE_DISABLED") ||
        error?.errors?.some(({ reason }) => reason === "accessNotConfigured")
      )
      return yield* new CalendarFailed({
        message: error?.message ?? `Google Calendar answered ${res.status}`,
        ...(disabled && { reason: "api_disabled" as const })
      })
    })

    const requestConference = (requestId: string) => ({ createRequest: { requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } })
    const conferenceOf = Effect.fnUntraced(function* (response: HttpClientResponse.HttpClientResponse) {
      const raw = yield* bodyAs(response, Schema.Unknown)
      const item = toItem(raw)
      if (!item) return yield* failed("Google Calendar didn't return the event.")
      const status = item.link && meetingKey(item.link) ? "ready" : item.meetPending ? "pending" : "failed"
      return { item, status } satisfies typeof MeetingConference.Type
    })

    const eventUrl = (eventId: string) => `${CALENDAR}/${encodeURIComponent(eventId)}`
    const unsupportedEventId = (id: string) => /^(?:secondary|task|routine):/.test(id)
    const conference = (personId: string, eventId: string) => Effect.flatMap(api(personId, HttpClientRequest.get(eventUrl(eventId))), conferenceOf)
    const addConference = Effect.fn("google.addConference")(function* (personId: string, eventId: string) {
      if (unsupportedEventId(eventId)) return yield* failed("This calendar item is read-only in Zorel.")
      const url = eventUrl(eventId)
      const current = yield* api(personId, HttpClientRequest.get(url))
      const raw = yield* bodyAs(current, Schema.Unknown)
      const item = toItem(raw)
      if (!item || item.readOnly) return yield* failed("This calendar item is read-only in Zorel.")
      if (item.meetPending) return { item, status: "pending" as const }
      if (item.link) {
        if (meetingKey(item.link)) return { item, status: "ready" as const }
        return yield* failed("This event already has a call link.")
      }
      const etag = isObj(raw) && typeof raw.etag === "string" ? raw.etag : undefined
      const requestId = createHash("sha256").update(JSON.stringify([personId, eventId, etag ?? crypto.randomUUID()])).digest("hex")
      const patch = HttpClientRequest.patch(url, { urlParams: { conferenceDataVersion: "1" }, ...(etag && { headers: { "if-match": etag } }) })
      const response = yield* api(personId, HttpClientRequest.bodyJsonUnsafe(patch, { conferenceData: requestConference(requestId) }))
      return yield* conferenceOf(response)
    })

    function pages<T>(personId: string, url: string, query: Record<string, string>, shape: Schema.Codec<{ readonly items?: readonly T[] | undefined; readonly nextPageToken?: string | undefined }, unknown>) {
      return Effect.gen(function* () {
        const items: T[] = []
        const seen = new Set<string>()
        let pageToken: string | undefined
        do {
          const res = yield* api(personId, HttpClientRequest.get(url, { urlParams: { ...query, ...(pageToken && { pageToken }) } }))
          const page = yield* bodyAs(res, shape)
          if (!page) return yield* failed("Google Calendar returned an unreadable response.")
          items.push(...(page.items ?? []))
          pageToken = page.nextPageToken
          if (pageToken && seen.has(pageToken)) return yield* failed("Google Calendar returned a repeated page.")
          if (pageToken) seen.add(pageToken)
        } while (pageToken)
        return items
      })
    }

    const listTasks = Effect.fnUntraced(function* (personId: string, from: number, to: number) {
      // Google Tasks exposes a calendar date, encoded as UTC, regardless of the viewer's time zone.
      const lists = yield* pages(personId, `${TASKS_API}/users/@me/lists`, { maxResults: "100" }, TaskLists)
      const query = {
        dueMin: new Date(from - DAY_MS).toISOString(),
        dueMax: new Date(to + DAY_MS).toISOString(),
        showCompleted: "false",
        maxResults: "100"
      }
      const groups = yield* Effect.forEach(lists, (list) =>
        Effect.map(pages(personId, `${TASKS_API}/lists/${encodeURIComponent(list.id)}/tasks`, query, Tasks), (tasks) =>
          tasks.flatMap((task): AgendaItem[] => {
            const start = Date.parse(task.due?.slice(0, 10) ?? "")
            if (!Number.isFinite(start)) return []
            const end = start + DAY_MS
            const key = createHash("sha256").update(JSON.stringify([list.id, task.id])).digest("base64url")
            return [{
              id: `task:${key}`, kind: "googleTask", title: task.title, start, end,
              dateRange: { start: dateOf(start), end: dateOf(end) }, calendarName: list.title, readOnly: true
            }]
          })), { concurrency: 4 })
      return groups.flat()
    })

    const stopRequest = (channel: { id: string; resourceId: string }) =>
      HttpClientRequest.post(`${CALENDAR_API}/channels/stop`).pipe(HttpClientRequest.bodyJsonUnsafe({ id: channel.id, resourceId: channel.resourceId }))
    const stopChannel = (token: string, channel: { id: string; resourceId: string }) =>
      send(HttpClientRequest.bearerToken(stopRequest(channel), token)).pipe(Effect.ignore, Effect.timeoutOption("5 seconds"), Effect.asVoid)

    const watch = Effect.fnUntraced(function* (personId: string, path: string, channel: typeof CalendarChannel.Type) {
      const generation = generationOf(personId)
      const connectionId = read(personId)?.connectionId
      const token = yield* access(personId)
      if (generation !== generationOf(personId) || connectionId !== read(personId)?.connectionId) return yield* failed("The Google Calendar connection changed.")
      const request = HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe({
        id: channel.id, type: "web_hook", address: channel.address, token: channel.token, expiration: channel.expiration
      }))
      const response = yield* send(HttpClientRequest.bearerToken(request, token))
      const watched = yield* bodyAs(response, Schema.Struct({ resourceId: Schema.String, expiration: Schema.String }))
      if (response.status >= 300 || !watched || !Number.isFinite(Number(watched.expiration))) return yield* failed("Google did not confirm the notification channel.")
      const registered = { id: channel.id, resourceId: watched.resourceId, expires: Number(watched.expiration) }
      const stop = stopChannel(token, registered)
      if (generation !== generationOf(personId) || connectionId !== read(personId)?.connectionId) {
        yield* stop
        return yield* failed("The Google Calendar connection changed.")
      }
      return { ...registered, stop }
    })
    const stopWatch = (personId: string, channel: { id: string; resourceId: string }) =>
      api(personId, stopRequest(channel)).pipe(Effect.asVoid)

    const listWindow = Effect.fn("google.list")(function* (personId: string, from: number, to: number) {
      // Previous grants and older brokers only include the events scope.
      yield* access(personId)
      const scope = read(personId)?.scope?.split(/\s+/)
      const primaryOnly = !scope?.includes(GOOGLE_CALENDAR_LIST_SCOPE)
      const urlParams = { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: "true", orderBy: "startTime", timeZone: zone(), maxResults: "250" }
      const eventsOf = (id: string) => Effect.map(pages(personId, calendarEvents(id), urlParams, Events), (events) =>
        events.flatMap((event) => {
          const item = toItem(event)
          return item ? [item] : []
        }))
      const extra = Effect.gen(function* () {
        const calendars = yield* pages(personId, `${CALENDAR_API}/users/me/calendarList`, { maxResults: "250", minAccessRole: "reader" }, CalendarList)
        const selected = calendars.filter((calendar) => !calendar.primary && calendar.selected === true)
        const reads = yield* Effect.forEach(selected, (calendar) => Effect.match(eventsOf(calendar.id), {
          onSuccess: (items) => {
            const calendarName = calendar.summaryOverride ?? calendar.summary ?? "Google Calendar"
            const calendarKey = keyOf(calendar.id)
            return items.map((item) => ({ ...item, id: `secondary:${calendarKey}:${item.id}`, calendarKey, calendarName, readOnly: true }))
          },
          onFailure: () => null
        }), { concurrency: 4 })
        const items = dedupeHolidays(reads, selected)
        return { items, failed: reads.some((items) => items === null), ids: selected.map(({ id }) => id), calendars: selected.map((calendar) => ({ key: keyOf(calendar.id), name: calendar.summaryOverride ?? calendar.summary ?? "Google Calendar" })) }
      })
      const [primary, secondary, tasks] = yield* Effect.all([
        eventsOf("primary"),
        primaryOnly ? Effect.succeed({ items: [], failed: false, ids: [], calendars: [] }) : Effect.orElseSucceed(extra, () => ({ items: [], failed: true, ids: [], calendars: [] })),
        scope?.includes(GOOGLE_TASKS_SCOPE)
          ? Effect.match(listTasks(personId, from, to), {
              onSuccess: (items) => ({ status: "ready" as const, items }),
              onFailure: (error) => ({ status: "failed" as const, items: [], failure: error.reason })
            })
          : Effect.succeed({ status: "permission" as const, items: [] })
      ], { concurrency: "unbounded" })
      return {
        items: [...primary, ...secondary.items, ...tasks.items].sort((a, b) => a.start - b.start),
        primaryOnly, secondaryFailed: secondary.failed, calendars: secondary.calendars, tasks: tasks.status,
        watchPaths: [`${CALENDAR}/watch`, ...(!primaryOnly ? [`${CALENDAR_API}/users/me/calendarList/watch`] : []), ...secondary.ids.map((id) => `${calendarEvents(id)}/watch`)],
        ...("failure" in tasks && tasks.failure && { tasksFailure: tasks.failure })
      }
    })

    const recurrence = (rule: NonNullable<NewMeeting["repeat"]>) => {
      if (typeof rule === "string") return [`RRULE:FREQ=${rule.toUpperCase()}`]
      const parts = [`FREQ=${rule.frequency.toUpperCase()}`, `INTERVAL=${rule.interval}`]
      if (rule.weekdays) parts.push(`BYDAY=${rule.weekdays.map((day) => `${rule.ordinal ?? ""}${day}`).join(",")}`)
      if (rule.end?.kind === "count") parts.push(`COUNT=${rule.end.count}`)
      if (rule.end?.kind === "date") parts.push(`UNTIL=${rule.end.date.replaceAll("-", "")}`)
      if (rule.end?.kind === "time") parts.push(`UNTIL=${new Date(rule.end.at).toISOString().replace(/[-:]|\.\d{3}/g, "")}`)
      return [`RRULE:${parts.join(";")}`]
    }
    const eventBody = (m: MeetingPatch & Partial<NewMeeting>) => ({
      ...(m.repeat && { recurrence: recurrence(m.repeat) }),
      ...(m.generateMeet && { conferenceData: requestConference(crypto.randomUUID()) }),
      ...(m.title !== undefined && { summary: m.title }),
      ...(m.dateRange ? { start: { date: m.dateRange.start }, end: { date: m.dateRange.end } } : {
        ...(m.start !== undefined && { start: { dateTime: new Date(m.start).toISOString(), timeZone: m.timeZone ?? zone() } }),
        ...(m.end !== undefined && { end: { dateTime: new Date(m.end).toISOString(), timeZone: m.timeZone ?? zone() } })
      }),
      ...(m.people !== undefined && { attendees: m.people.map((email) => ({ email })) }),
      ...(m.location !== undefined || m.link !== undefined ? { location: m.location ?? m.link } : {}),
      ...(m.description !== undefined && { description: m.description }),
      ...(m.location !== undefined && { extendedProperties: { private: {
        zorelPhysicalLocation: "1",
        ...(m.link !== undefined && { zorelMeetingLink: m.link || null })
      } } })
    })

    // The connected account's e-mail ("" when Google sent none); undefined when not connected.
    const account = (personId: string): string | undefined => {
      const s = read(personId)
      return s ? (s.email ?? "") : undefined
    }

    const hasDrive = (personId: string) => read(personId)?.scope?.split(/\s+/).includes(GOOGLE_DRIVE_SCOPE) ?? false

    return {
      account,
      hasDrive,
      /** A new Google Sheets file in the person's Drive, made by Google from an Excel file; its address. */
      createSheet: Effect.fn("google.createSheet")(function* (personId: string, name: string, xlsx: Uint8Array) {
        const edge = crypto.randomUUID()
        const about = JSON.stringify({ name, mimeType: "application/vnd.google-apps.spreadsheet" })
        const body = Buffer.concat([
          Buffer.from(`--${edge}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${about}\r\n--${edge}\r\ncontent-type: ${XLSX_TYPE}\r\n\r\n`), xlsx, Buffer.from(`\r\n--${edge}--`)
        ])
        const request = HttpClientRequest.post(DRIVE_UPLOAD, { urlParams: { uploadType: "multipart", fields: "webViewLink" } }).pipe(HttpClientRequest.bodyUint8Array(body, `multipart/related; boundary=${edge}`))
        const made = yield* bodyAs(yield* api(personId, request, false, 120), Schema.Struct({ webViewLink: Schema.String })) // Google converts it before it answers
        return made?.webViewLink.startsWith("https://docs.google.com/") ? made.webViewLink : yield* failed("Google Drive didn't return the file's address.")
      }),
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
        const connectionId = read(personId)?.connectionId
        return { configured: !!client(), connected: email !== undefined, email: email || null, ...(connectionId && { connectionId }) }
      },
      /** Where the person agrees, with a state only this sign-in has. */
      start: Effect.fn("google.start")(function* (personId: string, allowed: () => boolean = () => true, wantsDrive = false) {
        const generation = generationOf(personId)
        const drive = wantsDrive || hasDrive(personId) // connecting again keeps what they had allowed
        if (!allowed()) return yield* stale()
        if (cloud) yield* cloud.sync
        const c = client()
        if (!c) return yield* failed("Google Calendar isn't configured on this Zorel: add your Google client in Settings › Connectors.")
        const now = yield* Clock.currentTimeMillis
        for (const [k, p] of pending) if (now - p.at > PENDING_MS) pending.delete(k)
        const verifier = randomBytes(32).toString("base64url")
        const challenge = createHash("sha256").update(verifier).digest("base64url")
        if (c.cloud && cloud) {
          // Zorel Cloud makes the address and signs the state; Google sends the person back to it, and it on to this server.
          const url = yield* Effect.mapError(cloud.begin({ features: drive ? ["calendar", "drive"] : ["calendar"], dest: c.redirect, challenge }), (e) => failed(e.message))
          const state = new URL(url).searchParams.get("state")
          if (!state) return yield* failed("Zorel Cloud sent no sign-in address.")
          if (generation !== generationOf(personId) || !allowed()) return yield* stale()
          pending.set(state, { personId, verifier, redirect: c.redirect, at: now, generation })
          return url
        }
        const state = randomBytes(16).toString("base64url")
        if (generation !== generationOf(personId) || !allowed()) return yield* stale()
        pending.set(state, { personId, verifier, redirect: c.redirect, at: now, generation })
        const q = new URLSearchParams({
          client_id: c.id, redirect_uri: c.redirect, response_type: "code", scope: drive ? `${OAUTH_SCOPE} ${GOOGLE_DRIVE_SCOPE}` : OAUTH_SCOPE, state, access_type: "offline", prompt: "consent",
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
        if (!p || (yield* Clock.currentTimeMillis) - p.at > PENDING_MS || p.generation !== generationOf(p.personId)) return yield* stale()
        const s = yield* token({ grant_type: "authorization_code", code, code_verifier: p.verifier, redirect_uri: p.redirect }, read(p.personId), state)
        return yield* Effect.gen(function* () {
          if (p.generation !== generationOf(p.personId)) return yield* stale()
          yield* save(p.personId, { ...s, connectionId: randomBytes(16).toString("base64url") })
          return { personId: p.personId, email: s.email }
        }).pipe(Semaphore.withPermit(committing))
      }),
      disconnect: (personId: string, channels: readonly { id: string; resourceId: string }[] = []) => Effect.gen(function* () {
        const token = yield* Effect.gen(function* () {
          disconnected.set(personId, generationOf(personId) + 1)
          for (const [state, request] of pending) if (request.personId === personId) pending.delete(state)
          const token = read(personId)?.access_token
          yield* secrets.set(googleKey(personId), "")
          return token
        }).pipe(Semaphore.withPermit(committing))
        // Best effort with the token already in memory. An expired token leaves the channel to expire by itself.
        if (token) yield* Effect.forEach(channels, (channel) => stopChannel(token, channel), { concurrency: 4, discard: true }).pipe(
          Effect.timeoutOption("5 seconds")
        )
      }),
      listWindow,
      watch,
      stopWatch,
      list: (personId: string, from: number, to: number) => Effect.map(listWindow(personId, from, to), ({ items }) => items),
      conference,
      addConference,
      deleteMeeting: Effect.fn("google.deleteMeeting")(function* (personId: string, eventId: string) {
        if (unsupportedEventId(eventId)) return yield* failed("This calendar item is read-only in Zorel.")
        const url = eventUrl(eventId)
        const current = yield* api(personId, HttpClientRequest.get(url))
        const raw = yield* bodyAs(current, Schema.Unknown)
        const item = toItem(raw)
        if (!item || item.readOnly) return yield* failed("This calendar item is read-only in Zorel.")
        const etag = current.headers.etag ?? (isObj(raw) && typeof raw.etag === "string" ? raw.etag : undefined)
        yield* api(personId, HttpClientRequest.delete(url, { urlParams: { sendUpdates: "all" }, ...(etag && { headers: { "if-match": etag } }) }))
      }),
      startMeeting: Effect.fn("google.startMeeting")(function* (personId: string, { title, requestId }: typeof StartMeetingNow.Type) {
        const start = yield* Clock.currentTimeMillis
        const request = HttpClientRequest.post(CALENDAR, { urlParams: { conferenceDataVersion: "1" } })
        const res = yield* api(personId, HttpClientRequest.bodyJsonUnsafe(request, {
          ...eventBody({ title, start, end: start + 30 * 60_000 }),
          id: requestId,
          conferenceData: requestConference(requestId)
        }), true)
        return yield* (res.status === 409 ? conference(personId, requestId) : conferenceOf(res))
      }),
      write: Effect.fn("google.write")(function* (personId: string, m: MeetingPatch & Partial<NewMeeting>, eventId?: string) {
        if (eventId !== undefined && m.repeat) return yield* failed("Choose repetition when creating a meeting.")
        if (eventId !== undefined && unsupportedEventId(eventId)) return yield* failed("This calendar item is read-only in Zorel.")
        const params = { urlParams: { conferenceDataVersion: "1" } }
        let request = eventId === undefined ? HttpClientRequest.post(CALENDAR, params) : HttpClientRequest.patch(eventUrl(eventId), params)
        const body = eventBody(m)

        if (eventId !== undefined && m.people !== undefined) {
          const current = yield* api(personId, HttpClientRequest.get(eventUrl(eventId)))
          const raw = yield* bodyAs(current, Schema.Unknown)
          if (!isObj(raw) || raw.attendeesOmitted === true) return yield* failed("Google Calendar didn't return the complete guest list.")
          const existing = new Map(
            (Array.isArray(raw.attendees) ? raw.attendees : []).filter(isObj)
              .filter((guest): guest is typeof guest & { email: string } => typeof guest.email === "string")
              .map((guest) => [guest.email.toLowerCase(), guest])
          )
          body.attendees = m.people.map((email) => {
            const guest = existing.get(email.toLowerCase())
            if (!guest) return { email }
            const { displayName, optional, resource, responseStatus, comment, additionalGuests } = guest
            return { email: guest.email, displayName, optional, resource, responseStatus, comment, additionalGuests }
          })
          const etag = current.headers.etag ?? (typeof raw.etag === "string" ? raw.etag : undefined)
          if (etag) request = HttpClientRequest.setHeader(request, "if-match", etag)
        }

        const res = yield* api(personId, HttpClientRequest.bodyJsonUnsafe(request, body))
        return toItem(yield* bodyAs(res, Schema.Unknown)) ?? (yield* failed("Google Calendar didn't return the event."))
      })
    } as const
  })

/** Google Calendar, one for the server: the routes and the callback share the sign-ins under way. */
export class GoogleCalendar extends Context.Service<GoogleCalendar, Effect.Success<ReturnType<typeof makeGoogleCalendar>>>()("GoogleCalendar") {
  // With Zorel Cloud's client inside: used only when the person has not opted out and has no client of their own (specs/051-zorel-cloud).
  static layer = Layer.effect(GoogleCalendar, Effect.gen(function* () { return yield* makeGoogleCalendar(process.env, yield* CloudBroker) })).pipe(Layer.provide([FetchHttpClient.layer, Layer.provide(CloudBroker.layer, FetchHttpClient.layer)]))
}

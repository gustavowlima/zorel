// The server's side of Zorel Cloud (specs/051-zorel-cloud): a typed client of its signed API (the contract is
// packages/contracts/src/cloud.ts). Every call is signed with this server's identity key, the one the relay already knows.
// On by default: `cloud:enabled` (the preferences) is only an opt-out ("0"), and a Google client of their own, or the
// desktop's built-in one, always wins over the cloud. Nothing here keeps a token: the Google tokens stay in the secrets, as with any other client.
import { CALENDAR_CHANNEL, CalendarChannel, type GoogleBegin, GoogleBeginResult, type GoogleRefreshRequest, type GoogleTokenRequest, GoogleTokens, signCloudRequest } from "@zorel/contracts/cloud"
import { Context, Data, Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { SERVER_KEY, serverIdentity, type ServerIdentity } from "#server/devices/devices"
import { CLOUD_URL } from "#server/devices/relay-address"
import { fileVault } from "#server/secrets"

export const CLOUD_ENABLED = "cloud:enabled"

/** What the cloud couldn't do, in its own words when it has any. */
export class CloudFailed extends Data.TaggedError("CloudFailed")<{ readonly message: string }> {}

type Tokens = typeof GoogleTokens.Type
const Refusal = Schema.Struct({ message: Schema.String })

export const makeCloudBroker = (o: {
  readonly preference: Effect.Effect<string | undefined>
  readonly save: (value: string) => Effect.Effect<void>
  readonly identity: Effect.Effect<ServerIdentity>
  readonly http: HttpClient.HttpClient
  readonly baseUrl?: string
}) =>
  Effect.gen(function* () {
    const base = o.baseUrl ?? CLOUD_URL
    // `enabled()` is read in many synchronous places; the preference is read again before each operation (`sync`) and on a change.
    let on = (yield* o.preference) !== "0"
    const sync = Effect.map(o.preference, (v) => {
      on = v !== "0"
    })

    const call = <A, I>(path: string, body: unknown, shape: Schema.Codec<A, I>) =>
      Effect.gen(function* () {
        const text = JSON.stringify(body)
        const headers = yield* Effect.flatMap(o.identity, (id) => signCloudRequest(id, "POST", path, text))
        const res = yield* o.http.execute(HttpClientRequest.post(`${base}${path}`).pipe(HttpClientRequest.setHeaders(headers), HttpClientRequest.bodyText(text, "application/json")))
        const json = yield* Effect.orElseSucceed(res.json, () => undefined)
        if (res.status >= 300) {
          const why = yield* Effect.orElseSucceed(Schema.decodeUnknownEffect(Refusal)(json), () => undefined)
          return yield* new CloudFailed({ message: why?.message ?? `Zorel Cloud answered ${res.status}` })
        }
        return yield* Schema.decodeUnknownEffect(shape)(json)
      }).pipe(
        Effect.timeout("30 seconds"),
        Effect.mapError((e) => (e instanceof CloudFailed ? e : new CloudFailed({ message: "Zorel Cloud is not reachable or answered something unexpected." })))
      )

    return {
      identity: o.identity,
      enabled: () => on,
      sync,
      setEnabled: (value: boolean) =>
        Effect.andThen(
          o.save(value ? "" : "0"),
          Effect.sync(() => {
            on = value
          })
        ),
      issueCalendarChannel: () => call(CALENDAR_CHANNEL, {}, CalendarChannel),
      /** Google's address for a sign-in that returns to `dest` (this server's own callback), bound to the PKCE `challenge`. */
      begin: (input: typeof GoogleBegin.Type) => Effect.map(call("/v1/oauth/google/begin", input, GoogleBeginResult), (r) => r.url),
      /** The code Google sent back, redeemed with the verifier and the state the cloud signed. */
      token: (input: typeof GoogleTokenRequest.Type): Effect.Effect<Tokens, CloudFailed> => call("/v1/oauth/google/token", input, GoogleTokens),
      refresh: (input: typeof GoogleRefreshRequest.Type): Effect.Effect<Tokens, CloudFailed> => call("/v1/oauth/google/refresh", input, GoogleTokens)
    } as const
  })

export class CloudBroker extends Context.Service<CloudBroker, Effect.Success<ReturnType<typeof makeCloudBroker>>>()("CloudBroker") {
  static layer = Layer.effect(
    CloudBroker,
    Effect.gen(function* () {
      const store = yield* Store
      const vault = fileVault(yield* DataDir)
      return yield* makeCloudBroker({
        preference: store.preference(CLOUD_ENABLED),
        save: (value) => store.setPreference(CLOUD_ENABLED, value),
        identity: yield* Effect.cached(serverIdentity(vault.get(SERVER_KEY), (jwk) => vault.set(SERVER_KEY, jwk))), // once: a first run makes the key, later calls must not make another
        http: yield* HttpClient.HttpClient
      })
    })
  )
}

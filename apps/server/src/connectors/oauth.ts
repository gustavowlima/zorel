// Connectors that sign in with OAuth (the MCP authorization spec, through the SDK: discovery, dynamic client
// registration, PKCE, refresh). One provider per MCP server: its client registration, tokens and PKCE verifier live
// in the system keychain (never in the database). Connecting gives an authorization URL the person opens; the
// service redirects back to this server (/api/oauth/callback) with a code and the state Zorel issued, which is
// checked before anything is exchanged.
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js"
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js"
import { Clock, Data, Effect } from "effect"
import { oauthKey, type SecretStore } from "#server/secrets"

type Stored = { client?: OAuthClientInformationMixed | undefined; tokens?: OAuthTokens | undefined; verifier?: string | undefined }

// state → server id and the person signing in, for authorizations started and not yet finished (10 min).
const pending = new Map<string, { serverId: string; personId: string; at: number }>()
const PENDING_MS = 10 * 60_000

// This server's address as the browser reaches it (set by start()).
const callbackUrl = () => `${process.env.ZOREL_ORIGIN ?? "http://127.0.0.1:4317"}/api/oauth/callback`

export class McpOAuth implements OAuthClientProvider {
  authorizeUrl: string | undefined
  constructor(
    private readonly secrets: SecretStore,
    private readonly serverId: string,
    private readonly personId: string // whose account (spec 030): every person signs in with their own
  ) {}
  private read(): Stored {
    try {
      return JSON.parse(this.secrets.get(oauthKey(this.serverId, this.personId)) ?? "{}") as Stored
    } catch {
      return {}
    }
  }
  // The SDK waits for a promise.
  private save(value: string) {
    return Effect.runPromise(this.secrets.set(oauthKey(this.serverId, this.personId), value))
  }
  private write(patch: Stored) {
    return this.save(JSON.stringify({ ...this.read(), ...patch }))
  }
  get redirectUrl() {
    return callbackUrl()
  }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: "Zorel", redirect_uris: [callbackUrl()], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }
  }
  state() {
    const s = crypto.randomUUID()
    pending.set(s, { serverId: this.serverId, personId: this.personId, at: Date.now() })
    return s
  }
  clientInformation() {
    return this.read().client
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    return this.write({ client })
  }
  tokens() {
    return this.read().tokens
  }
  saveTokens(tokens: OAuthTokens) {
    return this.write({ tokens })
  }
  redirectToAuthorization(url: URL) {
    this.authorizeUrl = url.toString()
  }
  saveCodeVerifier(verifier: string) {
    return this.write({ verifier })
  }
  codeVerifier() {
    return this.read().verifier ?? ""
  }
  // The service rejected what Zorel has: start over from what it says is stale.
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all") return this.save("")
    if (scope === "client") return this.write({ client: undefined, tokens: undefined })
    if (scope === "tokens") return this.write({ tokens: undefined })
    if (scope === "verifier") return this.write({ verifier: undefined })
    return undefined
  }
}

export const isSignedIn = (secrets: SecretStore, serverId: string, personId: string) => !!new McpOAuth(secrets, serverId, personId).tokens()?.access_token

// The account a sign-in is for, when the service says so: the e-mail in the OpenID id_token it may return with the
// tokens (spec 030: Suas contas shows it). Undefined when it sent none.
export function accountOf(secrets: SecretStore, serverId: string, personId: string): string | undefined {
  const idToken = (new McpOAuth(secrets, serverId, personId).tokens() as { id_token?: unknown } | undefined)?.id_token
  if (typeof idToken !== "string") return undefined
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: unknown }
    return typeof claims.email === "string" ? claims.email : undefined
  } catch {
    return undefined
  }
}

// Tokens belong to one address and one sign-in method. Editing a connector to another address, or away from OAuth,
// forgets them, so they never travel to a different service. Staying on OAuth at the same address keeps them.
export const forgetsTokens = (before: { url: string; auth: "none" | "oauth" }, after: { url: string; auth: "none" | "oauth" }) =>
  after.url !== before.url || (before.auth === "oauth" && after.auth !== "oauth")

/** A sign-in that didn't go through, in words for the person. */
export class SignInFailed extends Data.TaggedError("SignInFailed")<{ readonly message: string }> {}
const authorize = (provider: McpOAuth, options: Parameters<typeof auth>[1]) =>
  Effect.tryPromise({ try: () => auth(provider, options), catch: (e) => new SignInFailed({ message: e instanceof Error ? e.message : String(e) }) })

/** Starts (or refreshes) the sign-in: the URL to open, or null when Zorel already holds a working token. */
export const startSignIn = Effect.fn("oauth.start")(function* (secrets: SecretStore, serverId: string, serverUrl: string, personId: string) {
  const provider = new McpOAuth(secrets, serverId, personId)
  return (yield* authorize(provider, { serverUrl })) === "REDIRECT" ? (provider.authorizeUrl ?? null) : null
})

/** Whose sign-in a state is, while it waits. */
export const startedBy = (state: string): string | undefined => pending.get(state)?.personId

/** The service sent the person back: check the state, exchange the code. Whose sign-in it was, and for which connector. */
export const finishSignIn = Effect.fn("oauth.finish")(function* (secrets: SecretStore, state: string, code: string, urlOf: (serverId: string) => Effect.Effect<string | undefined>) {
  const p = pending.get(state)
  pending.delete(state)
  if (!p || (yield* Clock.currentTimeMillis) - p.at > PENDING_MS) return yield* new SignInFailed({ message: "This sign-in link expired or was already used. Connect again from Zorel." })
  const serverUrl = yield* urlOf(p.serverId)
  if (!serverUrl) return yield* new SignInFailed({ message: "That connector no longer exists." })
  const result = yield* authorize(new McpOAuth(secrets, p.serverId, p.personId), { serverUrl, authorizationCode: code })
  if (result !== "AUTHORIZED") return yield* new SignInFailed({ message: "The service didn't authorize Zorel." })
  return { serverId: p.serverId, personId: p.personId }
})

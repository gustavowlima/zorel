// Notices to a browser (the web app on a phone's home screen, or a desktop browser): the Web Push protocol. The server
// posts to the address the browser gave it (Apple's, Google's, Mozilla's or Microsoft's push service), signed with the
// server's identity key (VAPID, RFC 8292) and sealed for that browser alone (RFC 8291): the push service reads nothing.
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto"
import { Context, Effect } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import type { ServerIdentity } from "./devices"

export type PushSubscription = { readonly endpoint: string; readonly p256dh: string; readonly auth: string }

// The address comes from the browser and the server posts to it: only the push services browsers use, never an address of
// the server's own network.
const SERVICES = [/^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)+notify\.windows\.com$/]
const bytesOf = (v: unknown, size: number) => {
  const bytes = typeof v === "string" && v.length <= 200 ? Buffer.from(v, "base64url") : undefined
  return bytes?.length === size ? bytes : undefined
}

/** What `PushSubscription.toJSON()` gives in the browser, checked; undefined when it isn't one of a known push service. */
export function subscriptionOf(v: unknown): PushSubscription | undefined {
  const { endpoint, keys } = (v ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }
  if (typeof endpoint !== "string" || endpoint.length > 2000 || !URL.canParse(endpoint)) return undefined
  const url = new URL(endpoint)
  if (url.protocol !== "https:" || url.port || url.username || !SERVICES.some((s) => s.test(url.hostname))) return undefined
  const [p256dh, auth] = [bytesOf(keys?.p256dh, 65), bytesOf(keys?.auth, 16)]
  if (!p256dh || p256dh[0] !== 4 || !auth) return undefined
  return { endpoint: url.href, p256dh: p256dh.toString("base64url"), auth: auth.toString("base64url") }
}

/** RFC 8291: one record of aes128gcm. `made` is the RFC's own key and salt, for its test vector. */
export function seal(text: string, to: Pick<PushSubscription, "p256dh" | "auth">, made?: { key: Buffer; salt: Buffer }): Buffer {
  const ours = createECDH("prime256v1")
  if (made) ours.setPrivateKey(made.key)
  else ours.generateKeys()
  const salt = made?.salt ?? randomBytes(16)
  const [theirs, mine] = [Buffer.from(to.p256dh, "base64url"), ours.getPublicKey()]
  const derive = (key: Uint8Array, salt: Uint8Array, info: Uint8Array | string, size: number) => Buffer.from(hkdfSync("sha256", key, salt, info, size))
  const shared = derive(ours.computeSecret(theirs), Buffer.from(to.auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, mine]), 32)
  const cipher = createCipheriv("aes-128-gcm", derive(shared, salt, "Content-Encoding: aes128gcm\0", 16), derive(shared, salt, "Content-Encoding: nonce\0", 12))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()])
}

/** The server's public key as the browser wants it when it subscribes (`applicationServerKey`). */
export const pushKey = ({ publicJwk }: Pick<ServerIdentity, "publicJwk">) =>
  Buffer.concat([Buffer.from([4]), Buffer.from(publicJwk.x!, "base64url"), Buffer.from(publicJwk.y!, "base64url")]).toString("base64url")

const TTL_S = 12 * 60 * 60 // a phone that is off hears it when it comes back, for half a day
const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url")
const signedFor = (identity: Pick<ServerIdentity, "sign">, endpoint: string) => {
  const token = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + TTL_S, sub: "https://zorel.dev" })}`
  return Effect.map(identity.sign(token), (signature) => `${token}.${signature}`)
}

/** Sends one notice. "gone": the browser took the permission back or the app was removed, so the address is over. */
export const webPush = (identity: Pick<ServerIdentity, "sign" | "publicJwk">) => (to: PushSubscription, text: string) =>
  Effect.gen(function* () {
    const response = yield* HttpClient.execute(
      HttpClientRequest.post(to.endpoint).pipe(
        HttpClientRequest.setHeaders({ ttl: String(TTL_S), urgency: "high", "content-encoding": "aes128gcm", authorization: `vapid t=${yield* signedFor(identity, to.endpoint)}, k=${pushKey(identity)}` }),
        HttpClientRequest.bodyUint8Array(seal(text, to), "application/octet-stream")
      )
    )
    if (response.status === 404 || response.status === 410) return "gone" as const
    if (response.status >= 300) return yield* Effect.fail({ message: `the push service answered ${response.status}` }) // never the address
    return "sent" as const
  }).pipe(
    Effect.timeout("30 seconds"),
    Effect.mapError((e) => ({ message: "_tag" in e ? e._tag : e.message })), // an HTTP error's own words carry the address
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.provide(FetchHttpClient.layer)
  )

// Only a server has browsers to tell (main.ts gives it its key); the desktop's engine has none.
export const WebPush = Context.Reference<ReturnType<typeof webPush> | undefined>("WebPush", { defaultValue: () => undefined })

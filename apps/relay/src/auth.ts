// The one place a key's identity is checked (apps/server/src/devices/devices.ts `serverIdentity` makes the key): a signature over a
// text, ECDSA P-256 with SHA-256, from a public key (JWK). The id it gives is the key's fingerprint, SHA-256 of its public
// key (SPKI) in base64url: the id the relay routes by and the id the pairing invite carries. The relay's sign-in (a nonce)
// and the signed requests to /v1 (specs/051-zorel-cloud, section 2) both go through `identityOf`.
import { Effect } from "effect"

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const

export const b64u = (bytes: ArrayBuffer | Uint8Array): string => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url")

// The id of the key `jwk` if `sig` is its signature over `text`; undefined otherwise (also for anything that doesn't read as a key).
export const identityOf = (text: string, jwk: JsonWebKey, sig: string): Effect.Effect<string | undefined> =>
  Effect.tryPromise(async () => {
    const { d: _private, ...publicJwk } = jwk // only the public half is ever used here
    const key = await crypto.subtle.importKey("jwk", publicJwk, ECDSA, true, ["verify"])
    const ok = await crypto.subtle.verify(SIGN, key, Buffer.from(sig, "base64url"), new TextEncoder().encode(text))
    if (!ok) return undefined
    return b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", key)))
  }).pipe(Effect.orElseSucceed(() => undefined))

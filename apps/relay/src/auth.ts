// A server proves it holds its identity key (apps/server/src/devices.ts `serverIdentity`): it signs the nonce the relay
// sent, with ECDSA P-256 and SHA-256. Its id on the relay is the fingerprint that the pairing invite carries
// (SHA-256 of the public key, base64url), so the phone checks the same value the relay routes by.

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const

export const b64u = (bytes: ArrayBuffer | Uint8Array): string => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url")

// The server's id if the signature over `nonce` checks out for the public key `jwk`; undefined otherwise.
export async function verifyServer(nonce: string, jwk: JsonWebKey, sig: string): Promise<string | undefined> {
  try {
    const { d: _private, ...publicJwk } = jwk // only the public half is ever used here
    const key = await crypto.subtle.importKey("jwk", publicJwk, ECDSA, true, ["verify"])
    const ok = await crypto.subtle.verify(SIGN, key, Buffer.from(sig, "base64url"), new TextEncoder().encode(nonce))
    if (!ok) return undefined
    return b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", key)))
  } catch {
    return undefined
  }
}

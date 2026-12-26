// What a server that updates itself accepts (setup/auto.ts): the release's server.json, signed with the updater's key
// (the desktop app's own). The signature covers the version and what each download must be, so nothing else is trusted:
// not the network, not the release page, and never a request's word for it.
import { Schema } from "effect"
import { createPublicKey, verify } from "node:crypto"

const Sha256 = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))
/** `bundles`: the sha256 of zorel-server-linux-<arch>.tar.gz. `image`: the Docker image by its digest, never by a tag. */
export const Release = Schema.Struct({
  version: Schema.String.check(Schema.isPattern(/^\d+\.\d+\.\d+$/)),
  bundles: Schema.Struct({ x64: Sha256, arm64: Sha256 }),
  image: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9.:/_-]*@sha256:[0-9a-f]{64}$/))
})
export type Release = typeof Release.Type

// A minisign file is lines of text around one in base64; Tauri's signer hands the whole file in base64 once more.
const line = (file: string, i: number) => Buffer.from(Buffer.from(file, "base64").toString("utf8").split("\n")[i] ?? "", "base64")

/** Whether `sig` (minisign's, over BLAKE2b) signs `text` with `pubkey`, both as Tauri's signer writes them. */
export function signedBy(pubkey: string, text: string, sig: string): boolean {
  const key = line(pubkey, 1) // "Ed", the key's id (8 bytes), the key (32)
  const made = line(sig, 1) // "ED", the id of the key that signed, the signature (64)
  if (key.length !== 42 || made.length !== 74 || made.toString("latin1", 0, 2) !== "ED" || !key.subarray(2, 10).equals(made.subarray(2, 10))) return false
  const hash = new Bun.CryptoHasher("blake2b512").update(text).digest()
  return verify(null, hash, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key.subarray(10).toString("base64url") }, format: "jwk" }), made.subarray(10))
}

/** The signed release, or undefined for anything that isn't one. */
export function releaseOf(pubkey: string, text: string, sig: string): Release | undefined {
  if (!signedBy(pubkey, text, sig)) return undefined
  try {
    return Schema.decodeUnknownSync(Schema.fromJsonString(Release))(text)
  } catch {
    return undefined
  }
}

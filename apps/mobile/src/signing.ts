// Signed requests from this phone (packages/contracts capabilities.ts, the team server's capability matrix): what
// decides, controls or changes for everyone carries this device's signature in three headers, over the canonical text
// (device, method, path with query, SHA-256 of the body, time, one-use nonce). The app asks for biometrics first;
// reading and working need neither.
import { sha256 } from "@noble/hashes/sha2.js"
import { capabilityOf, SIGNATURE_HEADERS, SIGNED_CAPABILITIES, signedRequestText } from "@zorel/contracts/capabilities"
import { Base64Url } from "effect/encoding"
import { type Device, signText } from "./pairing.ts"

// Whether a request must be signed (and so wait for the biometric check): the same table the server enforces.
export const needsSignature = (d: Device, method: string, path: string, body?: unknown) =>
  SIGNED_CAPABILITIES.has(capabilityOf(method.toUpperCase(), path.split("?")[0]!, { body, deviceId: d.deviceId }))

// The headers for one request. `path` with its query, as sent; `body` exactly as sent (the JSON text), or none. The
// nonce is new for every request (random bytes, base64url, 16 to 100 characters).
export function signedHeaders(d: Device, method: string, path: string, body: string | undefined, nonce: string, now = Date.now()): Record<string, string> {
  const bodySha256 = Base64Url.encode(sha256(new TextEncoder().encode(body ?? "")))
  const text = signedRequestText({ deviceId: d.deviceId, method, path, bodySha256, signedAt: now, nonce })
  return { [SIGNATURE_HEADERS.signature]: signText(d.secretKey, text), [SIGNATURE_HEADERS.signedAt]: String(now), [SIGNATURE_HEADERS.nonce]: nonce }
}

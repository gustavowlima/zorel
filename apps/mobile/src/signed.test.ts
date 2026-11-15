// The phone's signed requests: what the matrix frees, what it signs inside a confirmed action, what it refuses to send
// outside one, and what a failure means for the person. The signature itself is checked against the server's guard in
// pairing.test.ts; here, that the headers carry a valid one over the canonical text.
import { expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { SIGNATURE_HEADERS, signedRequestText } from "@zorel/contracts/capabilities"
import { Base64Url } from "effect/encoding"
import { cutOf } from "./cuts.ts"
import { type Device, newSecretKey, publicJwk } from "./pairing.ts"
import { NeedsConfirmation, pathOf, problemOf, SignatureRefused, signatureFor, signedAction, signingFetch } from "./signed.ts"

const device: Device = { server: "https://z.example", deviceId: "dev-1", name: "iPhone", fingerprint: "f".repeat(43), secretKey: newSecretKey(new Uint8Array(48).fill(7)) }
const nonce = () => "n".repeat(24)
const NOW = 1_700_000_000_000
const b64 = (bytes: Uint8Array) => Base64Url.encode(bytes)

test("the path with its query is what's signed", () => {
  expect(pathOf("https://z.example/api/chats/c1/git/commit")).toBe("/api/chats/c1/git/commit")
  expect(pathOf("https://z.example/api/browser?chat=c1")).toBe("/api/browser?chat=c1")
  expect(pathOf("https://z.example:8443?x=1#frag")).toBe("/?x=1")
  expect(pathOf("https://z.example")).toBe("/")
})

test("reading and working are free; deciding is refused outside a confirmed action", () => {
  expect(signatureFor(device, "GET", "https://z.example/api/chats/c1/git", undefined, false, nonce)).toEqual({})
  expect(signatureFor(device, "POST", "https://z.example/api/chats/c1/git/draft", '{"kind":"commit"}', false, nonce)).toEqual({})
  // Creating a chat is work, unless it carries its own access (QA D1): then it changes for everyone.
  expect(signatureFor(device, "POST", "https://z.example/api/chats", '{"projectId":null,"agentIds":["a"]}', false, nonce)).toEqual({})
  expect(() => signatureFor(device, "POST", "https://z.example/api/chats", '{"agentIds":["a"],"access":"full"}', false, nonce)).toThrow(NeedsConfirmation)
  expect(() => signatureFor(device, "POST", "https://z.example/api/chats/c1/git/commit", '{"message":"x"}', false, nonce)).toThrow(NeedsConfirmation)
  // Keeping a memory of one's own is work; a byte body reads the same as its text.
  expect(signatureFor(device, "POST", "https://z.example/api/memories", new TextEncoder().encode('{"scope":"user","text":"x"}'), false, nonce)).toEqual({})
})

test("inside a confirmed action, the headers carry this phone's signature over the canonical text", () => {
  const body = '{"message":"Fix the price"}'
  const headers = signatureFor(device, "post", "https://z.example/api/chats/c1/git/commit", body, true, nonce, NOW)
  expect(headers[SIGNATURE_HEADERS.signedAt]).toBe(String(NOW))
  expect(headers[SIGNATURE_HEADERS.nonce]).toBe(nonce())
  const text = signedRequestText({ deviceId: "dev-1", method: "POST", path: "/api/chats/c1/git/commit", bodySha256: b64(sha256(new TextEncoder().encode(body))), signedAt: NOW, nonce: nonce() })
  const jwk = publicJwk(device.secretKey)
  const point = new Uint8Array([4, ...decode(jwk.x), ...decode(jwk.y)])
  expect(p256.verify(decode(headers[SIGNATURE_HEADERS.signature]!), new TextEncoder().encode(text), point, { lowS: false })).toBe(true)
})

const decode = (s: string) => new Uint8Array(Buffer.from(s, "base64url"))

test("the fetch signs only inside signedAction, and a refused signature means the clock", async () => {
  const sent: Array<Record<string, string>> = []
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  let reply = answer(200, { sha: "abc" })
  const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ ...((init?.headers as Record<string, string>) ?? {}) })
    return reply
  }) as typeof fetch
  const f = signingFetch(device, base, nonce)
  const commit = () => f("https://z.example/api/chats/c1/git/commit", { method: "POST", headers: { "content-type": "application/json" }, body: '{"message":"x"}' })
  await expect(commit()).rejects.toBeInstanceOf(NeedsConfirmation)
  expect(sent).toHaveLength(0) // never left the phone
  expect((await signedAction(commit)).status).toBe(200)
  expect(sent[0]?.[SIGNATURE_HEADERS.signature]).toBeString()
  expect(sent[0]?.["content-type"]).toBe("application/json")
  await expect(commit()).rejects.toBeInstanceOf(NeedsConfirmation) // the confirmation was for that one action
  reply = answer(403, { error: "bad_signature" })
  await expect(signedAction(commit)).rejects.toBeInstanceOf(SignatureRefused)
  // A free request goes untouched.
  await f("https://z.example/api/chats", { method: "GET" })
  expect(sent.at(-1)?.[SIGNATURE_HEADERS.signature]).toBeUndefined()
})

test("what a failure means for the person", () => {
  expect(problemOf(new SignatureRefused())).toBe("clock")
  expect(problemOf(new TypeError("Network request failed"))).toBe("offline")
  expect(problemOf({ reason: { response: { status: 403 } } })).toBe("forbidden")
  expect(problemOf({ reason: { response: { status: 500 } } })).toBe("failed")
  expect(problemOf(new NeedsConfirmation("POST", "/x"))).toBe("failed")
})

test("the server's close codes", () => {
  expect(cutOf(4401)).toBe("session_ended")
  expect(cutOf(4403)).toBe("device_removed")
  expect(cutOf(4409)).toBe("access_changed")
  expect(cutOf(1000)).toBeUndefined()
  expect(cutOf(undefined)).toBeUndefined()
})

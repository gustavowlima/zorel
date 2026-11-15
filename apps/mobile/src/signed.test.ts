// The phone's signed requests: what the matrix frees, what only a confirmed action's own fetch signs (never the app's,
// not even at the same time), what it refuses to send otherwise, and what a failure means for the person. The signature itself is checked against the server's guard in
// pairing.test.ts; here, that the headers carry a valid one over the canonical text.
import { expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { SIGNATURE_HEADERS, signedRequestText } from "@zorel/contracts/capabilities"
import { Base64Url } from "effect/encoding"
import { cutOf } from "./cuts.ts"
import { type Device, newSecretKey, publicJwk } from "./pairing.ts"
import { type Confirmation, NeedsConfirmation, pathOf, problemOf, SignatureRefused, signatureFor, signedAction, signingFetch, socketSignature } from "./signed.ts"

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

const COMMIT = "https://z.example/api/chats/c1/git/commit"
const commitInit = (message: string): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message }) })
const headersOf = (init?: RequestInit) => ({ ...((init?.headers as Record<string, string>) ?? {}) })

test("only the action's own fetch signs; the app's fetch never does, and a refused signature means the clock", async () => {
  const sent: Array<Record<string, string>> = []
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  let reply = answer(200, { sha: "abc" })
  const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(headersOf(init))
    return reply
  }) as typeof fetch
  const app = signingFetch(device, base, nonce)
  await expect(app(COMMIT, commitInit("x"))).rejects.toBeInstanceOf(NeedsConfirmation)
  // Even inside a confirmed action, the app's fetch doesn't sign: only the one made with its Confirmation does.
  await expect(signedAction(() => app(COMMIT, commitInit("x")))).rejects.toBeInstanceOf(NeedsConfirmation)
  expect(sent).toHaveLength(0) // never left the phone
  expect((await signedAction((c) => signingFetch(device, base, nonce, c)(COMMIT, commitInit("x")))).status).toBe(200)
  expect(sent[0]?.[SIGNATURE_HEADERS.signature]).toBeString()
  expect(sent[0]?.["content-type"]).toBe("application/json")
  reply = answer(403, { error: "bad_signature" })
  await expect(signedAction((c) => signingFetch(device, base, nonce, c)(COMMIT, commitInit("x")))).rejects.toBeInstanceOf(SignatureRefused)
  // A free request goes untouched.
  reply = answer(200, [])
  await app("https://z.example/api/chats", { method: "GET" })
  expect(sent.at(-1)?.[SIGNATURE_HEADERS.signature]).toBeUndefined()
})

test("while a confirmed action waits on the network, another request at the same time can't ride on it (QA P1)", async () => {
  const sent: Array<{ body: string; signed: boolean }> = []
  let release = () => {}
  const network = new Promise<void>((r) => {
    release = r
  })
  const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const first = sent.length === 0
    sent.push({ body: String(init?.body), signed: headersOf(init)[SIGNATURE_HEADERS.signature] !== undefined })
    if (first) await network // the action's request is still on its way; any other answers at once
    return new Response(JSON.stringify({ sha: "abc" }), { status: 200 })
  }) as typeof fetch
  const app = signingFetch(device, base, nonce)
  const action = signedAction((c) => signingFetch(device, base, nonce, c)(COMMIT, commitInit("the action's")))
  // The action's request is out and waiting; meanwhile, any other screen asks for a signed one.
  await Promise.resolve()
  const other = app(COMMIT, commitInit("someone else's"))
  await expect(other).rejects.toBeInstanceOf(NeedsConfirmation)
  release()
  expect((await action).status).toBe(200)
  expect(sent).toEqual([{ body: JSON.stringify({ message: "the action's" }), signed: true }])
})

test("a Confirmation works only while its action runs, and only one signedAction made", async () => {
  const base = (async () => new Response("{}", { status: 200 })) as typeof fetch
  let kept: Confirmation | undefined
  await signedAction(async (c) => {
    kept = c
  })
  // Kept past its action: no longer signs.
  await expect(signingFetch(device, base, nonce, kept)(COMMIT, commitInit("late"))).rejects.toBeInstanceOf(NeedsConfirmation)
  // A look-alike isn't one.
  const forged: Confirmation = { live: () => true }
  await expect(signingFetch(device, base, nonce, forged)(COMMIT, commitInit("forged"))).rejects.toBeInstanceOf(NeedsConfirmation)
})

test("a socket's handshake signs by the same rule", async () => {
  const path = "/api/terminals?chat=c1&cols=80&rows=24"
  expect(() => socketSignature(device, path, undefined, nonce())).toThrow(NeedsConfirmation)
  expect(() => socketSignature(device, path, { live: () => true }, nonce())).toThrow(NeedsConfirmation)
  const headers = await signedAction(async (c) => socketSignature(device, path, c, nonce(), NOW))
  expect(headers[SIGNATURE_HEADERS.signedAt]).toBe(String(NOW))
  expect(headers[SIGNATURE_HEADERS.signature]).toBeString()
  let kept: Confirmation | undefined
  await signedAction(async (c) => {
    kept = c
  })
  expect(() => socketSignature(device, path, kept, nonce())).toThrow(NeedsConfirmation)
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

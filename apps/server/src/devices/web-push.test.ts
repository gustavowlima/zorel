import { expect, test } from "bun:test"
import { Effect } from "effect"
import { serverIdentity } from "./devices"
import { pushKey, seal, subscriptionOf, webPush } from "./web-push"

// RFC 8291, appendix A: its published example, nobody's key.
const RFC = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", // gitleaks:allow
  auth: "BTBZMqHH6r4Tts7J_aSIgg", // gitleaks:allow
  key: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", // gitleaks:allow
  salt: "DGv6ra1nlYgDCS1FRnbzlw", // gitleaks:allow
  sealed: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
}
const endpoint = "https://web.push.apple.com/abc"
const keys = { p256dh: RFC.p256dh, auth: RFC.auth }

test("seals as the RFC's own example does", () => {
  const made = { key: Buffer.from(RFC.key, "base64url"), salt: Buffer.from(RFC.salt, "base64url") }
  expect(seal("When I grow up, I want to be a watermelon", RFC, made).toString("base64url")).toBe(RFC.sealed)
})

test("only a push service's address with whole keys is a subscription", () => {
  expect(subscriptionOf({ endpoint, expirationTime: null, keys })).toEqual({ endpoint, ...keys })
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"]) expect(subscriptionOf({ endpoint: ok, keys })).toBeDefined()
  for (const bad of ["http://web.push.apple.com/x", "https://127.0.0.1/x", "https://web.push.apple.com.evil.example/x", "https://web.push.apple.com:8443/x", "https://a@web.push.apple.com/x", "https://evil.example/web.push.apple.com", "x", 7])
    expect(subscriptionOf({ endpoint: bad, keys })).toBeUndefined()
  for (const broken of [undefined, null, {}, { p256dh: RFC.p256dh, auth: "short" }, { p256dh: RFC.auth, auth: RFC.auth }]) expect(subscriptionOf({ endpoint, keys: broken })).toBeUndefined()
  expect(subscriptionOf(null)).toBeUndefined()
})

test("a notice is signed for its push service with the server's key; an address that is over says so", async () => {
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  const real = globalThis.fetch
  let status = 201
  const seen: Request[] = []
  globalThis.fetch = (async (url: string | URL, init: RequestInit) => (seen.push(new Request(url, init)), new Response(null, { status }))) as never
  try {
    const send = () => Effect.runPromise(Effect.result(webPush(identity)({ endpoint, ...keys }, "{}")))
    expect(await send()).toMatchObject({ success: "sent" })
    const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(seen[0]!.headers.get("authorization")!)!
    expect(k).toBe(pushKey(identity))
    const [head, claims, signature] = t!.split(".")
    const key = await crypto.subtle.importKey("raw", Buffer.from(k!, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(signature!, "base64url"), Buffer.from(`${head}.${claims}`))).toBe(true)
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toMatchObject({ aud: "https://web.push.apple.com", sub: "https://zorel.dev" })
    expect(seen[0]!.headers.get("content-encoding")).toBe("aes128gcm")
    status = 410
    expect(await send()).toMatchObject({ success: "gone" })
    status = 403
    expect(await send()).toMatchObject({ failure: { message: "the push service answered 403" } })
  } finally {
    globalThis.fetch = real
  }
})

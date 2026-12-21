import { expect, test } from "bun:test"
import { Effect } from "effect"
import { Secrets } from "../secrets"
import { MEETING_ACCOUNT_KEY, MEETING_ACCOUNT_NEEDS_SIGN_IN, replaceMeetingSession, savedMeetingCookies, signedInMeetingCookies } from "./account"

const session = {
  name: "__Secure-1PSID", value: "test-session", domain: ".google.com", path: "/",
  expires: -1, httpOnly: true, secure: true, sameSite: "Lax"
} as const

test("a fresh login keeps only a valid Google session and ignores unrelated origins", () => {
  expect(signedInMeetingCookies({ cookies: [session, { ...session, domain: "example.com" }] })).toEqual([session])
})

test("legacy Google account cookies survive export only for the root Google domain and stay HTTPS-only", () => {
  const legacy = { ...session, name: "SID", secure: false }
  const state = { cookies: [
    session, legacy, { ...legacy, name: "HSID" }, { ...legacy, name: "APISID" }, { ...legacy, name: "SIDCC" },
    { ...legacy, name: "SOCS" }, { ...legacy, domain: "accounts.google.com" }, { ...legacy, path: "/nested" },
    { ...legacy, expires: 5 }
  ] }
  const cookies = signedInMeetingCookies(state)
  expect(cookies?.map(({ name }) => name)).toEqual(["__Secure-1PSID", "SID", "HSID", "APISID", "SIDCC"])
  expect(cookies?.every(({ secure }) => secure)).toBe(true)
  expect(savedMeetingCookies(JSON.stringify(cookies))).toEqual(cookies)
})

test("consent cookies and an expired or incomplete Google session do not authenticate the bot", () => {
  expect(signedInMeetingCookies({ cookies: [{ ...session, name: "SOCS" }] })).toBeUndefined()
  expect(signedInMeetingCookies({ cookies: [{ ...session, expires: 5 }] })).toBeUndefined()
  expect(signedInMeetingCookies({ cookies: [{ ...session, value: "" }] })).toBeUndefined()
})

test("saved sessions distinguish valid cookies from an account that needs to sign in again", () => {
  expect(savedMeetingCookies(JSON.stringify([session]))).toEqual([session])
  expect(savedMeetingCookies(JSON.stringify([{ ...session, expires: 5 }]))).toBeUndefined()
  expect(savedMeetingCookies(MEETING_ACCOUNT_NEEDS_SIGN_IN)).toBeUndefined()
  expect(savedMeetingCookies("old or damaged data")).toBeUndefined()
})

test("a finished call cannot overwrite or invalidate a newer Google login", async () => {
  const previous = JSON.stringify([session])
  const renewed = JSON.stringify([{ ...session, value: "renewed" }])
  const signedInAgain = JSON.stringify([{ ...session, value: "signed-in-again" }])
  await Effect.runPromise(Effect.gen(function* () {
    const secrets = yield* Secrets
    expect(yield* replaceMeetingSession(secrets, renewed, previous)).toBe(true)
    expect(yield* replaceMeetingSession(secrets, signedInAgain)).toBe(true)
    expect(yield* replaceMeetingSession(secrets, MEETING_ACCOUNT_NEEDS_SIGN_IN, renewed)).toBe(false)
    expect(secrets.get(MEETING_ACCOUNT_KEY)).toBe(signedInAgain)
  }).pipe(Effect.provide(Secrets.memory({ [MEETING_ACCOUNT_KEY]: previous }))))
})

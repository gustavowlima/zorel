import { Effect, Schema, Semaphore } from "effect"
import type { SecretStore } from "../secrets"

export const MEETING_ACCOUNT_KEY = "meeting-bot-cookies"
export const MEETING_ACCOUNT_NEEDS_SIGN_IN = "zorel-meeting-account-needs-sign-in"
const accountWrite = Semaphore.makeUnsafe(1)

const googleSignInOrigins = new Set(["https://accounts.google.com", "https://myaccount.google.com", "https://www.google.com"])
export const isMeetingSignInOrigin = (url: URL | null) => url !== null && googleSignInOrigins.has(url.origin)
const Cookie = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  value: Schema.String.check(Schema.isMaxLength(4096)),
  domain: Schema.Literals([".google.com", "google.com", "accounts.google.com", "meet.google.com"]),
  path: Schema.String.check(Schema.isMaxLength(512)),
  expires: Schema.Number,
  httpOnly: Schema.Boolean,
  secure: Schema.Boolean,
  sameSite: Schema.Literals(["Strict", "Lax", "None"])
})
const CookieList = Schema.Array(Cookie).check(Schema.isMaxLength(100))
const fromState = Schema.Struct({ cookies: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(300)) })
const fromCookie = Schema.Struct({ domain: Schema.String })
const domains = new Set([".google.com", "google.com", "accounts.google.com", "meet.google.com"])
// Google still issues these account cookies without Secure. Restore them only over HTTPS.
const legacyAccountCookies = new Set(["SID", "HSID", "APISID", "SIDCC"])

export function meetingCookies(json: string, storageState = false) {
  const input: unknown = JSON.parse(json)
  const cookies = storageState
    ? Schema.decodeUnknownSync(fromState)(input).cookies.filter((item) => {
        const cookie = Schema.decodeUnknownOption(fromCookie)(item)
        return cookie._tag === "Some" && domains.has(cookie.value.domain)
      })
    : input
  return Schema.decodeUnknownSync(CookieList)(cookies).flatMap((cookie) => {
    if (!cookie.path.startsWith("/") || (cookie.expires >= 0 && cookie.expires <= Date.now() / 1000)) return []
    if (cookie.secure) return [cookie]
    const accountDomain = cookie.domain === ".google.com" || cookie.domain === "google.com"
    return accountDomain && cookie.path === "/" && legacyAccountCookies.has(cookie.name)
      ? [{ ...cookie, secure: true }]
      : []
  })
}

// Google sets these secure session cookies after sign-in. Consent/tracking cookies alone are not an account.
export function signedInMeetingCookies(state: unknown) {
  const cookies = meetingCookies(JSON.stringify(state), true)
  return hasSessionCookie(cookies) ? cookies : undefined
}

const hasSessionCookie = (cookies: ReturnType<typeof meetingCookies>) =>
  cookies.some(({ name, value, httpOnly }) => /^__Secure-[13]PSID$/.test(name) && httpOnly && value !== "")

export function savedMeetingCookies(saved: string) {
  try {
    const cookies = meetingCookies(saved)
    return hasSessionCookie(cookies) ? cookies : undefined
  } catch {
    return undefined
  }
}

// A call may finish after the operator signs in again. Keep the newer session in that case.
export const replaceMeetingSession = (secrets: SecretStore, next: string, previous?: string) =>
  Effect.suspend(() => {
    const current = secrets.get(MEETING_ACCOUNT_KEY)
    if (previous !== undefined && current !== previous) return Effect.succeed(false)
    return current === next
      ? Effect.succeed(true)
      : secrets.set(MEETING_ACCOUNT_KEY, next).pipe(Effect.as(true))
  }).pipe(Semaphore.withPermit(accountWrite))

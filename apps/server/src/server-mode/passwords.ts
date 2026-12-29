// Password rules and sign-in throttling for the web sign-in (spec 037 D8). Light on purpose: no imports.

export const MIN_PASSWORD = 12
export const MAX_PASSWORD = 128

// A small built-in list of what people pick first (all 12+ characters, as the minimum already refuses the short ones).
const COMMON = new Set(
  [
    "password1234", "password12345", "passwordpassword", "123456789012", "1234567890123", "123456123456", "qwertyuiop12", "qwertyuiopas", "qwertyuiop123",
    "iloveyou1234", "letmein12345", "welcome12345", "administrator", "admin1234567", "adminadmin12", "changeme1234", "changemenow", "trustno1trustno1",
    "abcdefghijkl", "abc123abc123", "000000000000", "111111111111", "aaaaaaaaaaaa", "zorelzorelzorel", "senha1234567", "senhasenha123", "mudar1234567",
    "correct horse battery staple", "monkey123456", "dragon123456", "football1234", "baseball1234", "sunshine1234", "princess1234", "superman1234"
  ].map((p) => p.toLowerCase())
)

// Why a password is refused, or undefined when it's fine. `email` is the address it goes with (its name part can't be the password).
export function passwordProblem(password: unknown, email?: string): "too_short" | "too_long" | "too_common" | "too_simple" | "has_email" | undefined {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) return "too_short"
  if (password.length > MAX_PASSWORD) return "too_long"
  const lower = password.toLowerCase()
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z]+$/, ""))) return "too_common"
  if (new Set(password).size < 5) return "too_simple"
  const name = email?.split("@")[0]
  if (name && name.length >= 4 && lower.includes(name)) return "has_email"
  return undefined
}

// Failures per key (an e-mail as typed, or a network address): FREE of them in WINDOW, then locked for a minute that
// doubles at each further failure, up to MAX_LOCK. A success releases the key, so a typo doesn't lock the real person
// out for long. In memory: one server process.
// ponytail: lost on restart and per process; a table if the server ever runs as several.
export interface Throttle {
  locked(key: string): boolean
  fail(key: string): { locked: boolean; justLocked: boolean }
  release(key: string): void
}
export function throttle(free: number, now = () => Date.now(), windowMs = 15 * 60_000, maxLockMs = 30 * 60_000): Throttle {
  const seen = new Map<string, { n: number; first: number; until: number }>()
  const live = (key: string) => {
    const e = seen.get(key)
    if (e && now() - e.first > windowMs && e.until <= now()) {
      seen.delete(key)
      return undefined
    }
    return e
  }
  return {
    locked: (key) => (live(key)?.until ?? 0) > now(),
    fail: (key) => {
      const e = live(key) ?? { n: 0, first: now(), until: 0 }
      const wasLocked = e.until > now()
      e.n += 1
      if (e.n > free) e.until = now() + Math.min(60_000 * 2 ** (e.n - free - 1), maxLockMs)
      seen.set(key, e)
      if (seen.size > 5000) for (const [k, v] of seen) if (now() - v.first > windowMs && v.until <= now()) seen.delete(k)
      return { locked: e.until > now(), justLocked: !wasLocked && e.until > now() }
    },
    release: (key) => void seen.delete(key)
  }
}

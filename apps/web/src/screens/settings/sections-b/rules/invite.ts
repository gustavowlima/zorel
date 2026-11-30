// What a person pastes to connect to a team server: the invite link `zorel://pair?url=<origin>&code=<code>&fp=<fp>` or,
// by hand, an address and a code. Ported from crates/zorel-wire/src/invite.rs (the phone's rules: apps/mobile/src/pairing.ts),
// so a link one client accepts the others do. Pure: nothing is requested here; the shell claims the code and checks the key.

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

/** The server's origin a pasted address points at: HTTPS, or HTTP on this machine only; no user or password in it. */
export function serverFrom(text: string): string | undefined {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return undefined
  }
  const ok = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname))
  return ok && url.username === "" && url.password === "" ? url.origin : undefined
}

/** An invite's address as the phone reads it: HTTPS assumed when no scheme is given, then `serverFrom`'s rule. */
export function serverOrigin(text: string): string | undefined {
  const typed = text.trim()
  return serverFrom(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(typed) ? typed : `https://${typed}`)
}

/** A code as the server compares it: case, spaces and dashes don't matter, i/l read as 1, o as 0. */
const codeKey = (typed: string): string =>
  typed
    .toUpperCase()
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/[^0-9A-Z]/g, "")

/** Twelve characters of Crockford base32 (no I, L, O or U), shown as XXXX-XXXX-XXXX; anything else is a typo. */
export function pairingCode(typed: string): string | undefined {
  const key = codeKey(typed)
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(key) ? `${key.slice(0, 4)}-${key.slice(4, 8)}-${key.slice(8)}` : undefined
}

export interface Invite {
  url: string
  code: string
  /** The fingerprint of the server's identity key (43 base64url characters) the claim's answer must be signed with. */
  fp: string | undefined
}

const isFingerprint = (fp: string) => /^[A-Za-z0-9_-]{43}$/.test(fp)

// decodeURIComponent: a broken %-escape or bytes that aren't UTF-8 are undefined.
const decode = (text: string): string | undefined => {
  try {
    return decodeURIComponent(text)
  } catch {
    return undefined
  }
}

/** `zorel://pair?url=…&code=…[&fp=…]` (or `zorel://pair/?…`), checked as the phone checks it. Undefined for anything else. */
export function parseInvite(link: string): Invite | undefined {
  const text = link.trim()
  if (text.slice(0, 12).toLowerCase() !== "zorel://pair") return undefined
  const rest = text.slice(12)
  const query = rest.startsWith("/?") ? rest.slice(2) : rest.startsWith("?") ? rest.slice(1) : undefined
  if (query === undefined) return undefined
  const params = new Map<string, string>()
  for (const part of query.split("&")) {
    // As the phone splits it: the key, and the value up to the next '='.
    const [rawKey = "", rawValue = ""] = part.split("=")
    const key = decode(rawKey)
    const value = decode(rawValue.replace(/\+/g, " "))
    if (key === undefined || value === undefined) return undefined
    if (key !== "") params.set(key, value)
  }
  const url = serverOrigin(params.get("url") ?? "")
  const code = pairingCode(params.get("code") ?? "")
  const fp = params.get("fp")
  if (url === undefined || code === undefined) return undefined
  if (fp !== undefined && !isFingerprint(fp)) return undefined
  return { url, code, fp }
}

/** "team.example.com" from "https://team.example.com". */
export const hostOf = (origin: string): string => origin.split("://")[1] ?? origin

/** What an invite's server said before its code is spent. */
export type Verdict = "verified" | "unverified" | "wrongServer" | "notAServer" | "unreachable"

/** Whether the code may be sent. */
export const mayPair = (verdict: Verdict): boolean => verdict === "verified" || verdict === "unverified"

type ClaimTarget = { ok: true; origin: string; code: string; fp: string | undefined } | { ok: false; key: "servers.invalid" | "servers.codeNeeded" | "servers.inviteNeeded" | "servers.inviteInvalid" | "servers.nameNeeded" }

/** What to claim from what the dialog holds: the typed address and code (by hand) or the pasted invite, and the person's name when the code is an invite; or why it cannot be. */
export function claimTarget(input: { byHand: boolean; pasted: string; address: string; code: string; nameNeeded: boolean; name: string }): ClaimTarget {
  let target: ClaimTarget
  if (input.byHand) {
    const typed = input.code.trim()
    const origin = serverFrom(input.address)
    target = origin === undefined ? { ok: false, key: "servers.invalid" } : typed === "" ? { ok: false, key: "servers.codeNeeded" } : { ok: true, origin, code: typed, fp: undefined }
  } else {
    const pasted = input.pasted.trim()
    const invite = parseInvite(pasted)
    target = pasted === "" ? { ok: false, key: "servers.inviteNeeded" } : invite === undefined ? { ok: false, key: "servers.inviteInvalid" } : { ok: true, origin: invite.url, code: invite.code, fp: invite.fp }
  }
  return target.ok && input.nameNeeded && input.name.trim() === "" ? { ok: false, key: "servers.nameNeeded" } : target
}

/** The line under a parsed invite: the host, and whether its server's key is the one the invite named. `verdict` undefined: still asking. */
export function verdictLine(host: string, verdict: Verdict | undefined): { key: "servers.checking" | "servers.verified" | "servers.unverified" | "servers.wrongServer" | "servers.notAServer" | "servers.noAnswer"; host: string; bad: boolean } {
  const key = { verified: "servers.verified", unverified: "servers.unverified", wrongServer: "servers.wrongServer", notAServer: "servers.notAServer", unreachable: "servers.noAnswer" } as const
  return verdict === undefined ? { key: "servers.checking", host, bad: false } : { key: key[verdict], host, bad: !mayPair(verdict) }
}

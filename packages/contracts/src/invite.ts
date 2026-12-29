// What a pairing code and an invite link are, one rule for the server, the web app and the phone. No imports: `zorel-server
// pair` loads it without the server. Which addresses count as a server is each client's own rule, so it is passed in (the
// phone also takes relay addresses, `/s/<id>`).

/** A code as the server compares it: case, spaces and dashes don't matter, i/l read as 1, o as 0. */
export const codeKey = (typed: string): string =>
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

/** The fingerprint of a server's identity key: SHA-256 in base64url, 43 characters. */
export const isFingerprint = (text: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(text)

export interface Invite {
  readonly url: string
  readonly code: string
  /** The fingerprint of the server's identity key, which the claim's answer must be signed with. */
  readonly fp?: string | undefined
}

/**
 * `zorel://pair?url=<address>&code=<code>[&fp=<fingerprint>]` (or `zorel://pair/?…`); undefined for anything else.
 * Read by hand: React Native's URL has no full searchParams.
 */
export function parseInvite(link: string, serverOrigin: (text: string) => string | undefined): Invite | undefined {
  const query = /^zorel:\/\/pair\/?\?(.*)$/i.exec(link.trim())?.[1]
  if (query === undefined) return undefined
  const params = new Map<string, string>()
  for (const part of query.split("&")) {
    const [key, value = ""] = part.split("=")
    try {
      if (key) params.set(decodeURIComponent(key), decodeURIComponent(value.replace(/\+/g, " ")))
    } catch {
      return undefined // a broken %-escape
    }
  }
  const url = serverOrigin(params.get("url") ?? "")
  const code = pairingCode(params.get("code") ?? "")
  const fp = params.get("fp")
  if (!url || !code || (fp !== undefined && !isFingerprint(fp))) return undefined
  return { url, code, fp }
}

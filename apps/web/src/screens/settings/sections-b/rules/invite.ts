// What a person pastes to connect to a team server: the invite link `zorel://pair?url=<origin>&code=<code>&fp=<fp>` or,
// by hand, an address and a code. The link is read by @zorel/contracts/invite, as the phone reads it.
// Pure: nothing is requested here; the shell claims the code and checks the key.
import { type Invite, parseInvite as readInvite } from "@zorel/client"

export type { Invite }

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

/** `zorel://pair?url=…&code=…[&fp=…]` with an address this app may connect to. Undefined for anything else. */
export const parseInvite = (link: string): Invite | undefined => readInvite(link, serverOrigin)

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

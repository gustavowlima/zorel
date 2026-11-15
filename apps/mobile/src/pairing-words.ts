// The safety words a phone shows after joining without the team's fingerprint — a code typed by hand or an invite
// without `fp` (QA M2-1 and revision 5 P2, security review S5 and D3): six words from SHA-256 over the server key's fingerprint and the code (packages/contracts
// security-words.ts), in the app's language. The person compares them with the ones the inviter's computer shows; a
// look-alike server that relayed the code has another key, so other words.
import type { Language } from "@zorel/i18n"
import type { Pairing } from "./pairing.ts"
import { SECURITY_WORDS, securityWords } from "@zorel/contracts/security-words"

// Which pairings show the words: every one without the team's fingerprint — a code typed by hand (QA revision 5, P2)
// or an invite link without `fp`. The QR carries the fingerprint and the claim checks it.
export const needsWords = (p: Pairing) => p.fp === undefined

export function wordsFor(fingerprint: string, code: string, language: Language): ReadonlyArray<string> | undefined {
  const list = language in SECURITY_WORDS ? (language as keyof typeof SECURITY_WORDS) : "en"
  try {
    return securityWords(fingerprint, code, list)
  } catch {
    return undefined // not a fingerprint or no code: nothing to compare, so nothing to keep (the caller refuses)
  }
}

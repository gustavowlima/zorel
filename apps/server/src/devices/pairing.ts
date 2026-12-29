// Pairing codes (spec 014): one-time, short-lived, typed by hand. Twelve characters of Crockford base32 (60 bits)
// shown as XXXX-XXXX-XXXX: no I, L, O or U to misread, and a typed i/l/o reads as 1/1/0. Only their hash is kept.
// A code is for a new device of someone in the team, or an invite (a role, no person yet: the claim makes the person
// with the name they type). Every code is made by someone who already proved who they are (another of the person's
// devices, signed; an admin; `zorel-server pair` run on the server itself), so the device it pairs is in at once. Light on purpose:
// the `zorel-server pair` command loads it without the server.
import type { Database } from "bun:sqlite"
import { createHash, randomBytes } from "node:crypto"
import type { Role } from "#server/server-mode/auth"

export const CODE_MS = 10 * 60 * 1000
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/** A new code, "K7Q4-M2XB-9TRD". */
export function newCode(): string {
  const bytes = randomBytes(12)
  const chars = [...bytes].map((b) => ALPHABET[b & 31]).join("")
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`
}

/** What a typed code is compared as: case, spaces and dashes don't matter; i/l read as 1, o as 0. */
export function codeKey(typed: string): string {
  return typed
    .toUpperCase()
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/[^0-9A-Z]/g, "")
}

export const codeHash = (typed: string) => createHash("sha256").update(codeKey(typed)).digest("base64url")

/** What a code is for: a new device of someone already in the team, or an invite that makes a new person. */
export type For = { personId: string; role?: undefined } | { personId?: undefined; role: Role }
type Row = { person_id: string | null; role: Role | null; device_name?: string | null; email?: string | null }
const forOf = (row: Row): For => (row.role ? { role: row.role } : { personId: row.person_id ?? "" })

/** Text as the person typed it: trimmed, at most `n` characters; nothing when empty or not text. */
export const clip = (v: unknown, n: number): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined)

/** Stores a code for `to`, working for `lasts` ms; `name` names the device it pairs (the claim uses it). */
export function issueCode(db: Database, to: For, lasts = CODE_MS, name?: string, email?: string): { code: string; expiresAt: number } {
  const code = newCode()
  const expiresAt = Date.now() + lasts
  db.query("INSERT INTO pairing_codes (hash, person_id, role, device_name, email, expires_at, used) VALUES (?, ?, ?, ?, ?, ?, 0)").run(codeHash(code), to.personId ?? null, to.role ?? null, name ?? null, email ?? null, expiresAt)
  return { code, expiresAt }
}

/** What a live code is for, without using it (an invite needs the person's name before it's spent). */
export function peekCode(db: Database, typed: string): (For & { email?: string | undefined }) | undefined {
  const row = db.query("SELECT person_id, role, email FROM pairing_codes WHERE hash = ? AND used = 0 AND expires_at > ?").get(codeHash(typed), Date.now()) as Row | null
  return row ? { ...forOf(row), email: row.email ?? undefined } : undefined
}

/** Why a typed code opens nothing, so the person is told what to do: already used, run out, or not one we know. */
export function codeFailure(db: Database, typed: string): "code_used" | "code_expired" | "code_invalid" {
  const row = db.query("SELECT used, expires_at FROM pairing_codes WHERE hash = ?").get(codeHash(typed)) as { used: number; expires_at: number } | null
  return !row ? "code_invalid" : row.used ? "code_used" : row.expires_at <= Date.now() ? "code_expired" : "code_invalid"
}

/** Uses a code (whatever happens next, it works once): what it was for, and the device's name when one was given. */
export function useCode(db: Database, typed: string): (For & { name?: string | undefined; email?: string | undefined }) | undefined {
  const row = db
    .query("UPDATE pairing_codes SET used = 1 WHERE hash = ? AND used = 0 AND expires_at > ? RETURNING person_id, role, device_name, email")
    .get(codeHash(typed), Date.now()) as Row | null
  return row ? { ...forOf(row), name: row.device_name ?? undefined, email: row.email ?? undefined } : undefined
}

/** What a screen shows for a code: the code and until when, the QR's text with the server key's fingerprint (so the
 * phone checks it reached this very server) and the same as a link (zorel://pair, the invite sent by message). */
export function pairingOffer(made: { code: string; expiresAt: number }, server: { url: string; fp: string }) {
  const qr = JSON.stringify({ v: 1, url: server.url, code: made.code, fp: server.fp })
  const link = `zorel://pair?${new URLSearchParams({ url: server.url, code: made.code, fp: server.fp })}`
  const web = `${server.url.replace(/\/$/, "")}/join?code=${made.code}` // the browser sign-up, code filled in
  return { ...made, qr, link, web }
}

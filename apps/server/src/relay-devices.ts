// The desktop's paired phones (specs/021-mobile-app/relay.md, owner decision 4): the devices table and the pairing codes
// the server mode already uses, owned by the local person (LOCAL_ACTOR). A code works once, for 10 minutes (pairing.ts).
import type { Database } from "bun:sqlite"
import { LOCAL_ACTOR } from "./access.ts"
import { issueCode, useCode } from "./pairing.ts"
import type { PairingClaim } from "./relay-bridge.ts"

// A device's public key as the table keeps it (a JWK), and back as the uncompressed point the sealing checks with.
export const jwkOf = (point: Uint8Array): string =>
  JSON.stringify({ kty: "EC", crv: "P-256", x: Buffer.from(point.slice(1, 33)).toString("base64url"), y: Buffer.from(point.slice(33, 65)).toString("base64url") })

export const pointOf = (jwk: string): Uint8Array | undefined => {
  try {
    const { x, y } = JSON.parse(jwk) as { x: string; y: string }
    return Uint8Array.from([4, ...Buffer.from(x, "base64url"), ...Buffer.from(y, "base64url")])
  } catch {
    return undefined
  }
}

// The code the desktop shows for a new phone.
export const phoneCode = (db: Database) => issueCode(db, { personId: LOCAL_ACTOR.id })

// The claim: the code must be the local owner's and unused. The code is spent once it is used, even if the store then
// fails (the phone asks for a new one).
export function claimPhone(db: Database, c: PairingClaim): boolean {
  const who = useCode(db, c.code)
  if (!who || who.personId !== LOCAL_ACTOR.id) return false
  try {
    db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, model, os) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)").run(
      c.deviceId,
      LOCAL_ACTOR.id,
      c.name,
      c.kind,
      jwkOf(c.publicKey),
      Date.now(),
      c.model ?? null,
      c.os ?? null
    )
    return true
  } catch {
    return false
  }
}

// What the bridge asks: the point of an active device, or nothing.
export function deviceKeys(db: Database) {
  return (deviceId: string): Uint8Array | undefined => {
    const row = db.query("SELECT public_key, state FROM devices WHERE id = ?").get(deviceId) as { public_key: string; state: string } | null
    return row?.state === "active" ? pointOf(row.public_key) : undefined
  }
}

export const revokePhone = (db: Database, id: string) => db.query("UPDATE devices SET state = 'revoked' WHERE id = ? AND person_id = ?").run(id, LOCAL_ACTOR.id)

export type PhoneRow = { id: string; name: string; kind: string; state: string; createdAt: number; model: string | null; os: string | null; usedAt: number | null }

export const listPhones = (db: Database) =>
  db.query("SELECT id, name, kind, state, created_at AS createdAt, model, os, used_at AS usedAt FROM devices WHERE person_id = ? ORDER BY created_at").all(LOCAL_ACTOR.id) as PhoneRow[]

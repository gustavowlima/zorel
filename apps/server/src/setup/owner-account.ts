import { Effect } from "effect"
import { addPerson, auditRaw, emailTaken, hasOwner, type ZorelAuth } from "#server/server-mode/auth"

/** The CLI has its own connection. Hold the write lock until the account and its membership are committed. */
export const createFirstOwner = Effect.fn("setup.createFirstOwner")(function* (
  auth: ZorelAuth,
  name: string,
  login: { email: string; password: string }
) {
  auth.db.exec("BEGIN IMMEDIATE")
  try {
    if (hasOwner(auth)) return "already_exists" as const
    if (yield* emailTaken(auth, login.email)) return "email_unusable" as const
    const id = yield* addPerson(auth, name, "owner", login)
    // A code printed by an earlier setup must not create another owner after this account exists.
    auth.db.query("UPDATE pairing_codes SET used = 1 WHERE role = 'owner' AND email IS NULL AND used = 0").run()
    auditRaw(auth.db, { action: "team.joined", actorId: id, target: { type: "person", id, name } })
    auth.db.exec("COMMIT")
    return "created" as const
  } finally {
    if (auth.db.inTransaction) auth.db.exec("ROLLBACK")
  }
}, Effect.uninterruptible)

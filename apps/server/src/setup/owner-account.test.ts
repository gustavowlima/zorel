import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { checkPassword, hasOwner, makeAuth, migrateAuth, roleOf } from "#server/server-mode/auth"
import { issueCode, peekCode } from "#server/devices/pairing"
import { Store } from "../db"
import { createFirstOwner } from "./owner-account"

test("the installer creates a web owner once, with a normal password credential and no browser session", async () => {
  const directory = mkdtempSync(join(tmpdir(), "zorel-setup-owner-"))
  const dbPath = join(directory, "zorel.db")
  const login = { email: "owner@example.test", password: "A private chair under glass 019" }
  await Effect.runPromise(Effect.provide(Effect.void, Store.layer(dbPath)))
  const auth = makeAuth({
    dbPath,
    secret: "s".repeat(43),
    mode: { host: "127.0.0.1", port: 4317, publicUrl: new URL("https://zorel.example.test"), folderRoots: [], trustedProxies: [] }
  })
  try {
    await Effect.runPromise(migrateAuth(auth))
    const oldCode = issueCode(auth.db, { role: "owner" }).code
    expect(peekCode(auth.db, oldCode)).toMatchObject({ role: "owner" })
    expect(await Effect.runPromise(createFirstOwner(auth, "Ana", login))).toBe("created")
    expect(peekCode(auth.db, oldCode)).toBeUndefined()
    expect(hasOwner(auth)).toBe(true)
    const person = await Effect.runPromise(checkPassword(auth, login.email, login.password))
    expect(person && roleOf(auth, person)).toBe("owner")
    const row = auth.db.query("SELECT password FROM auth_accounts WHERE providerId = 'credential'").get() as { password: string }
    expect(row.password).not.toBe(login.password)
    expect(auth.db.query("SELECT id FROM auth_sessions").all()).toEqual([])
    expect(await Effect.runPromise(createFirstOwner(auth, "Outro", { ...login, email: "other@example.test" }))).toBe("already_exists")
    expect(auth.db.query("SELECT email FROM auth_users").all()).toEqual([{ email: login.email }])
  } finally {
    auth.db.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

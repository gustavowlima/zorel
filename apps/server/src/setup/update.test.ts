import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { copyDb } from "./update.ts"

test("the database set aside comes back exactly: its WAL too, and nothing of the failed version's", async () => {
  const data = mkdtempSync(join(tmpdir(), "zorel-update-"))
  const copy = join(data, "before-update")
  mkdirSync(join(data, "backups"))
  writeFileSync(join(data, "zorel.db"), "good")
  writeFileSync(join(data, "zorel.db-wal"), "pending")
  writeFileSync(join(data, "vault.json"), "kept")
  await copyDb(data, copy)
  expect(readdirSync(copy).sort()).toEqual(["zorel.db", "zorel.db-wal"])

  writeFileSync(join(data, "zorel.db"), "half migrated")
  writeFileSync(join(data, "zorel.db-wal"), "new")
  writeFileSync(join(data, "zorel.db-shm"), "new")
  await copyDb(copy, data)
  expect(readFileSync(join(data, "zorel.db"), "utf8")).toBe("good")
  expect(readFileSync(join(data, "zorel.db-wal"), "utf8")).toBe("pending")
  expect(readdirSync(data)).not.toContain("zorel.db-shm") // it belongs to the failed version's file
  expect(readFileSync(join(data, "vault.json"), "utf8")).toBe("kept")
})

import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { blobStoreContract } from "./blob-store.contract.ts"
import { diskBlobStore } from "./disk.ts"

const dirs: string[] = []
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "zorel-blobs-"))
  dirs.push(d)
  return d
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

blobStoreContract("disk", () => diskBlobStore(fresh()))

test("disk: no temp file is left after a refused write, and permissions are private (POSIX)", async () => {
  const root = fresh()
  const s = diskBlobStore(root)
  await Effect.runPromise(Effect.result(s.put("w/a1/v1", new Uint8Array(20), { maxBytes: 5 })))
  expect(readdirSync(join(root, ".tmp"))).toEqual([])
  await Effect.runPromise(s.put("w/a1/v1", new Uint8Array(3), { maxBytes: 5 }))
  expect(existsSync(join(root, "w", "a1", "v1"))).toBe(true)
  if (process.platform !== "win32") {
    expect(statSync(join(root, "w", "a1", "v1")).mode & 0o777).toBe(0o600)
    expect(statSync(join(root, "w", "a1")).mode & 0o777).toBe(0o700)
  }
})

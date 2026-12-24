import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const dbPathIn = (dataDir: string) =>
  existsSync(join(dataDir, "zero.db")) && !existsSync(join(dataDir, "zorel.db"))
    ? join(dataDir, "zero.db")
    : join(dataDir, "zorel.db")

// Before the rename to Zorel the data lived in ~/.zero/zero.db. Keep using it where it exists (not moved: the
// database holds absolute paths of attachments and accounts).
export function defaultDataDir() {
  const legacy = join(homedir(), ".zero")
  const current = join(homedir(), ".zorel")
  return existsSync(legacy) && !existsSync(current) ? legacy : current
}

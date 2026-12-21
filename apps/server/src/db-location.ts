import { existsSync } from "node:fs"
import { join } from "node:path"

export const dbPathIn = (dataDir: string) =>
  existsSync(join(dataDir, "zero.db")) && !existsSync(join(dataDir, "zorel.db"))
    ? join(dataDir, "zero.db")
    : join(dataDir, "zorel.db")

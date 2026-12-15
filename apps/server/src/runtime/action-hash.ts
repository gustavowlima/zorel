// What an approval binds to (spec 047 item 2): the tool and the raw params that will run, as one SHA-256.
import { createHash } from "node:crypto"

// Canonical JSON: keys sorted at every depth, arrays keep their order, `undefined` and functions dropped (as JSON.stringify does).
const sorted = (_: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) : v

export const actionHash = (tool: string, params: unknown): string =>
  createHash("sha256").update(JSON.stringify({ tool, params }, sorted), "utf8").digest("hex")

export const ACTION_CHANGED = "The action changed after you approved it, so it was not run."

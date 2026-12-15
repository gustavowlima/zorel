// What an approval binds to (spec 047 item 2): the tool and the raw params that will run, as one SHA-256.
import { createHash } from "node:crypto"

// Canonical JSON: keys sorted by code point at every depth, arrays keep their order, no whitespace, `undefined` and
// functions dropped (as JSON.stringify does), `null` kept.
const canonical = (v: unknown): string | undefined => {
  if (v === undefined || typeof v === "function" || typeof v === "symbol") return undefined
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x) ?? "null").join(",")}]`
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>
    const parts = Object.keys(o).sort().flatMap((k) => { const c = canonical(o[k]); return c === undefined ? [] : [`${JSON.stringify(k)}:${c}`] })
    return `{${parts.join(",")}}`
  }
  return JSON.stringify(v)
}

export const actionHash = (tool: string, params: unknown): string =>
  createHash("sha256").update(canonical({ tool, params }) ?? "null", "utf8").digest("hex")

export const ACTION_CHANGED = "The action changed after you approved it, so it was not run."

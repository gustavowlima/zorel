import { EngineError } from "@zorel/client"

/** Engine requests carry JSON either in a decoded client error or in the platform error's message. */
export function errorBody(error: unknown): { _tag?: unknown; reason?: unknown; error?: unknown } | undefined {
  let body: unknown
  if (error instanceof EngineError) body = error.body
  else if (error instanceof Error) {
    try { body = JSON.parse(error.message) } catch { return undefined }
  }
  return typeof body === "object" && body !== null ? body : undefined
}

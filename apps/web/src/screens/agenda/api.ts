// What the page needs to know about the engine's agenda calls beyond their types.

/** The agenda's window: after its start, at most 31 days (the engine refuses more). */
export const MAX_WINDOW_MS = 31 * 24 * 60 * 60_000

/**
 * What the calendar said when it refused a write (`AgendaFailed`'s message), else undefined. The client hands the
 * engine's JSON body to `EngineError.body`.
 */
export function refusalMessage(error: unknown): string | undefined {
  const message = ((error as { body?: unknown } | null)?.body as { message?: unknown } | undefined)?.message
  return typeof message === "string" && message !== "" ? message : undefined
}

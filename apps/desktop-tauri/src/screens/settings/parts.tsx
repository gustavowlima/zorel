/** Logs a refused or failed call (never swallowed silently): `.catch(logFailure("what"))`. */
export const logFailure = (what: string) => (error: unknown) => console.error(what, error)

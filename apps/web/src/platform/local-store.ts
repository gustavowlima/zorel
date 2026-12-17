// This computer's small remembered choices (localStorage). Storage is a convenience: blocked (private mode), full or
// unreadable storage never throws here, a read falls back and a failed write is logged and the choice lasts this run.

export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

const local = (): Store | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** The saved string, or null when none (or storage is blocked). */
export function read(key: string, from: Store | undefined = local()): string | null {
  try {
    return from?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** Saves a string; null removes the key. */
export function write(key: string, value: string | null, to: Store | undefined = local()): void {
  try {
    if (value === null) to?.removeItem(key)
    else to?.setItem(key, value)
  } catch (error) {
    console.warn(`"${key}" was not saved`, error)
  }
}

/** The saved JSON value, or `fallback` when none or unreadable. */
export function readJson<T>(key: string, fallback: T, from: Store | undefined = local()): T {
  try {
    const raw = read(key, from)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

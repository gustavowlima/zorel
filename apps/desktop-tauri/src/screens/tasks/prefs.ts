// A choice this computer remembers (Lista or Quadro, the agenda's span): localStorage, never required to work.
import { useCallback, useState } from "react"

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = globalThis.localStorage?.getItem(key) as T | null
    return value !== null && allowed.includes(value) ? value : fallback
  } catch {
    return fallback // storage blocked: the default
  }
}

export function usePref<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readPref(key, allowed, fallback))
  const set = useCallback(
    (next: T) => {
      setValue(next)
      try {
        globalThis.localStorage?.setItem(key, next)
      } catch {
        // storage blocked: the choice lasts until the screen closes
      }
    },
    [key]
  )
  return [value, set]
}

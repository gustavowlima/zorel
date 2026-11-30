// A choice this computer remembers (Lista or Quadro, the agenda's span): localStorage, never required to work.
import { useCallback, useState } from "react"
import { read, write } from "../../platform/local-store"

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = read(key) as T | null
  return value !== null && allowed.includes(value) ? value : fallback
}

export function usePref<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readPref(key, allowed, fallback))
  const set = useCallback(
    (next: T) => {
      setValue(next)
      write(key, next)
    },
    [key]
  )
  return [value, set]
}

// This phone's own preferences, kept on it: for now only the dev tools (they show the terminal, as on the desktop).
// Until Ajustes comes (M6), the switch lives in the menu. Every screen that reads it hears a change at once.
import * as SecureStore from "expo-secure-store"
import { useCallback, useEffect, useState } from "react"

const KEY = "zorel.devTools"
let devTools: boolean | undefined
const listeners = new Set<(on: boolean) => void>()

export function useDevTools(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(devTools ?? false)
  useEffect(() => {
    listeners.add(setOn)
    if (devTools === undefined)
      SecureStore.getItemAsync(KEY).then(
        (v) => {
          devTools = v === "1"
          for (const l of listeners) l(devTools)
        },
        () => {}
      )
    return () => {
      listeners.delete(setOn)
    }
  }, [])
  const set = useCallback((next: boolean) => {
    devTools = next
    SecureStore.setItemAsync(KEY, next ? "1" : "0")
    for (const l of listeners) l(next)
  }, [])
  return [on, set] as const
}

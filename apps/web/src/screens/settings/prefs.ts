// General reads saved preferences and keeps the server's answer after each update.
import { useCallback, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import type { Preferences } from "./types"

export function usePreferences() {
  const { state, reload: load, setData } = useResource(() => engine.settings.preferences(), [], "settings.preferences")
  const [error, setError] = useState<string | null>(null)

  const put = useCallback(async (change: () => Promise<Preferences>): Promise<boolean> => {
    setError(null)
    try {
      setData(await change())
      return true
    } catch (e) {
      console.error("preferences", e)
      setError((e as Error).message)
      return false
    }
  }, [setData])

  return { state, error, load, put }
}

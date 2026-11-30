// The engine's preferences as General reads them: loaded once, each change is one PUT whose answer is the preferences now.
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine.ts"
import type { Preferences } from "./types.ts"

type PrefsState = { kind: "loading" } | { kind: "ready"; prefs: Preferences } | { kind: "failed"; message: string }

export function usePreferences() {
  const [state, setState] = useState<PrefsState>({ kind: "loading" })
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setState({ kind: "loading" })
    engine.settings
      .preferences()
      .then((prefs) => setState({ kind: "ready", prefs }))
      .catch((e: Error) => setState({ kind: "failed", message: e.message }))
  }, [])
  useEffect(load, [load])

  /** Sends one change; a failure is said (`error`) and the preferences stay as they were. */
  const put = useCallback(async (change: () => Promise<Preferences>): Promise<boolean> => {
    setError(null)
    try {
      setState({ kind: "ready", prefs: await change() })
      return true
    } catch (e) {
      console.error("preferences", e)
      setError((e as Error).message)
      return false
    }
  }, [])

  return { state, error, load, put }
}

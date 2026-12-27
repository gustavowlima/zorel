// Running one engine action with a busy name, a result line and a refusal line (what the GPUI tabs keep in their state).
import { useCallback, useRef, useState } from "react"
import { t } from "@zorel/i18n"
import { engine } from "../../../engine"

interface ActionState {
  /** The step being done, or null. */
  busy: string | null
  /** Git's or the engine's words after a refusal. */
  error: string | null
  /** The line saying the last step landed. */
  done: string | null
}

/** `run(step, work, { ok, fallback })` answers `{ value }` when it landed, undefined when it failed (a body-less answer is a value too); only one step at a time; a failure is logged and shown, never swallowed. */
export function useAction() {
  const [state, setState] = useState<ActionState>({ busy: null, error: null, done: null })
  const busy = useRef(false)
  const run = useCallback(async <T,>(step: string, work: () => Promise<T>, text: { ok?: string; fallback: string }): Promise<{ value: T } | undefined> => {
    if (busy.current) return undefined
    busy.current = true
    setState({ busy: step, error: null, done: null })
    try {
      const result = await work()
      setState({ busy: null, error: null, done: text.ok ?? null })
      return { value: result }
    } catch (error) {
      console.warn(step, error)
      setState({ busy: null, error: engine.panels.refusalOf(error, (reason) => t(`workspace.invalid.${reason}` as "workspace.invalid.missing")) ?? text.fallback, done: null })
      return undefined
    } finally {
      busy.current = false
    }
  }, [])
  return { ...state, run, clear: () => setState({ busy: null, error: null, done: null }) }
}

/** An address in the system's browser (http and https only). HACK: window.open until the shell gives the page an opener. */
export function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer")
}

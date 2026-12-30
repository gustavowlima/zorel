// Pausing all agents: the state, and the change.
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { subscribe } from "../state/resource"

export type PauseState = ReturnType<typeof usePaused>
/** Paused state of the engine (all agents): set by the button, read again when anyone changes it. */
export function usePaused() {
  const [paused, setPaused] = useState(false)
  const touched = useRef(false) // a press wins over a read that answers while it is being saved
  useEffect(() => {
    const read = () => void engine.workspaces.paused().then((p) => !touched.current && setPaused(p), (e: unknown) => console.warn("pause: could not read", e))
    read()
    return subscribe((item) => item.list === "pause" && read())
  }, [])
  const toggle = () => {
    touched.current = true
    const next = !paused
    setPaused(next)
    engine.workspaces.setPaused(next).catch((e: unknown) => {
      console.error("pause:", e)
      setPaused(!next)
    }).finally(() => { touched.current = false })
  }
  return { paused, toggle }
}

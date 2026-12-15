// How a screen reads the engine (spec 036): load once, show loading / ready / failed, keep the last data while it loads
// again, and load again when the engine says one of the lists this screen reads has changed (any person, any device).
import type { ListChanged } from "@zorel/client"
import { useCallback, useEffect, useRef, useState } from "react"
import { engine } from "../engine"

export type ListName = ListChanged["list"]
export type Resource<T> = { kind: "loading" } | { kind: "ready"; data: T; reloading: boolean } | { kind: "failed"; message: string }

// One `changes` stream for the whole app, shared by every screen that reads a list.
const listeners = new Set<(item: ListChanged) => void>()
let stop: (() => void) | undefined
/** Every change the engine tells (the same shared stream): the list, and for an artifact its `id` and `version`. Returns the stop function. */
export function subscribe(listener: (item: ListChanged) => void) {
  listeners.add(listener)
  stop ??= engine.changes((item) => {
    for (const each of listeners) each(item)
  })
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stop?.()
      stop = undefined
    }
  }
}

export function useResource<T>(load: () => Promise<T>, lists: readonly ListName[] = []) {
  const [state, setState] = useState<Resource<T>>({ kind: "loading" })
  const loader = useRef(load)
  loader.current = load
  const key = lists.join(",")

  const reload = useCallback(() => {
    setState((current) => (current.kind === "ready" ? { ...current, reloading: true } : current))
    loader
      .current()
      .then((data) => setState({ kind: "ready", data, reloading: false }))
      .catch((error: Error) => setState({ kind: "failed", message: error.message }))
  }, [])

  useEffect(() => {
    reload()
    if (key === "") return
    const watched = new Set(key.split(","))
    return subscribe((item) => watched.has(item.list) && reload())
  }, [key, reload])

  return { state, reload }
}

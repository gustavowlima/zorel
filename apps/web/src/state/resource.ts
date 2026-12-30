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

const reloaders = new Set<() => void>()
/** The engine was out of reach for a while and what changed meanwhile was not told: every list on screen is read again. */
export const reloadLists = () => {
  for (const reload of reloaders) reload()
}

// Snapshots live only in this app instance. Keys name both the resource and its query.
const CACHE_MS = 5 * 60_000
const CACHE_SIZE = 64
const cache = new Map<string, { at: number; data: unknown }>()
const pending = new Map<string, Promise<unknown>>()

/** Clear the data for a new app session, including reads still settling. */
export function clearResourceCache() {
  cache.clear()
  pending.clear()
}

function initial<T>(key: string | undefined): Resource<T> {
  const saved = key === undefined ? undefined : cache.get(key)
  if (saved && Date.now() - saved.at < CACHE_MS) return { kind: "ready", data: saved.data as T, reloading: false }
  return { kind: "loading" }
}

function remember(key: string, data: unknown) {
  cache.delete(key)
  cache.set(key, { at: Date.now(), data })
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next()
    if (!oldest.done) cache.delete(oldest.value)
  }
}

/** The engine (or the proxy in front of it) is not answering for now: still starting, restarting, or the socket dropped.
 * The desktop shell and the browser word it differently. */
export const isUnavailable = (message: string): boolean => /^50[234] |^service unavailable$|^lost the connection to the engine$|^failed to fetch$|^load failed$|^networkerror/i.test(message)

const outOfReach = (error: unknown) => error instanceof Error && isUnavailable(error.message)

/** What the engine's own `retry-after` asks for while it starts. */
const RETRY_MS = 1000

/** A read that found the engine unavailable is asked once more, a moment later. */
async function patient<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (!outOfReach(error)) throw error
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    return load()
  }
}

function read<T>(load: () => Promise<T>, key: string | undefined, reusePending: boolean): Promise<T> {
  if (key === undefined) return patient(load)
  const running = pending.get(key)
  if (reusePending && running) return running as Promise<T>
  const request = Promise.resolve().then(() => patient(load)).then(
    (data) => {
      if (pending.get(key) === request) {
        pending.delete(key)
        remember(key, data)
      }
      return data
    },
    (error: unknown) => {
      if (pending.get(key) === request) {
        pending.delete(key)
        if (!outOfReach(error)) cache.delete(key)
      }
      throw error
    }
  )
  pending.set(key, request)
  return request
}

export function useResource<T>(load: () => Promise<T>, lists: readonly ListName[] = [], cacheKey?: string) {
  const [result, setResult] = useState(() => ({ key: cacheKey, state: initial<T>(cacheKey) }))
  const loader = useRef(load)
  loader.current = load
  const activeKey = useRef(cacheKey)
  activeKey.current = cacheKey
  const version = useRef(0)
  const listsKey = lists.join(",")

  const refresh = useCallback((reusePending: boolean) => {
    if (activeKey.current !== cacheKey) return
    const request = ++version.current
    setResult((current) => {
      const state = current.key === cacheKey ? current.state : initial<T>(cacheKey)
      return { key: cacheKey, state: state.kind === "ready" ? { ...state, reloading: true } : { kind: "loading" } }
    })
    void read(loader.current, cacheKey, reusePending).then(
      (data) => {
        if (version.current === request) setResult({ key: cacheKey, state: { kind: "ready", data, reloading: false } })
      },
      (error: unknown) => {
        if (version.current !== request) return
        // Out of reach, what is on screen is still the best answer: it stays until the engine is back (`reloadLists`).
        setResult(({ state }) => ({ key: cacheKey, state: state.kind === "ready" && outOfReach(error) ? { ...state, reloading: false } : { kind: "failed", message: error instanceof Error ? error.message : String(error) } }))
      }
    )
  }, [cacheKey])

  const reload = useCallback(() => refresh(false), [refresh])

  /** A mutation returned the current value. An older read can no longer replace it. */
  const setData = useCallback((data: T) => {
    if (activeKey.current !== cacheKey) return
    version.current++
    if (cacheKey !== undefined) {
      pending.delete(cacheKey)
      remember(cacheKey, data)
    }
    setResult({ key: cacheKey, state: { kind: "ready", data, reloading: false } })
  }, [cacheKey])

  useEffect(() => {
    refresh(true)
    const watched = new Set(listsKey.split(","))
    const unsubscribe = listsKey === "" ? undefined : subscribe((item) => watched.has(item.list) && reload())
    if (unsubscribe) reloaders.add(reload)
    return () => {
      version.current++
      reloaders.delete(reload)
      unsubscribe?.()
    }
  }, [listsKey, refresh, reload])

  const state = result.key === cacheKey ? result.state : initial<T>(cacheKey)
  return { state, reload, setData }
}

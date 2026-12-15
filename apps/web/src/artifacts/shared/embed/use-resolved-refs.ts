// What an embedded reference shows: one shared store resolves every reference on screen. References asked for in the same tick
// go out as ONE call (50 at most per call), the answers are cached by address with their etag, and they are asked again when the
// window gains focus and, for a "live" reference, when the engine says its artifact has a new version (`push`: one shared
// subscription, answers coalesced in 100 ms, only for references on screen). Without the push channel (a resolve failed: the
// engine or its socket is away) a "live" reference is asked every 30 s instead. `refresh` asks again at once (the Refresh button).
// A failed call is the `unreachable` state with a retry, never an exception in the card.
import type { ArtifactRef, RefState, ResolvedRef } from "@zorel/client"
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import { engine } from "../../../engine"
import { subscribe as subscribeChanges } from "../../../state/resource"
import { refKey } from "./ref-address"

export type EmbedState = "loading" | RefState
export interface ResolvedSnapshot { state: EmbedState; resolved?: ResolvedRef }
export interface ResolvedRefResult extends ResolvedSnapshot { retry: () => void; refresh: () => void }
export type ResolveFn = (refs: ReadonlyArray<ArtifactRef>) => Promise<ReadonlyArray<ResolvedRef>>

export const MAX_PER_CALL = 50
export const LIVE_INTERVAL_MS = 30_000
export const PUSH_COALESCE_MS = 100
/** Tells the ids of artifacts that have a new version; returns the stop function. */
export type PushFn = (onUpdated: (artifactId: string) => void) => () => void
const LOADING: ResolvedSnapshot = { state: "loading" }
const UNREACHABLE: ResolvedSnapshot = { state: "unreachable" }

interface Entry { ref: ArtifactRef; snapshot: ResolvedSnapshot; pending: boolean; again?: boolean; listeners: Map<() => void, ArtifactRef["mode"]> }

export function createRefStore(resolve: ResolveFn, now: { visible: () => boolean } = { visible: () => document.visibilityState !== "hidden" }, push?: PushFn) {
  const entries = new Map<string, Entry>()
  let queue = new Set<string>()
  let scheduled = false
  let timer: ReturnType<typeof setInterval> | undefined
  let subscribers = 0
  let stopPush: (() => void) | undefined
  let pushUp = push !== undefined // false after a failed resolve (the engine is away): the poll covers until one succeeds again
  let updated = new Set<string>()
  let coalesce: ReturnType<typeof setTimeout> | undefined

  const emit = (entry: Entry) => {
    for (const notify of entry.listeners.keys()) notify()
  }

  const apply = (key: string, answer: ResolvedSnapshot) => {
    const entry = entries.get(key)
    if (!entry) return
    entry.pending = false
    if (entry.again) { entry.again = false; enqueue(key) } // an update arrived while this call was in flight
    const old = entry.snapshot
    // Same etag and state: keep the object, so nothing redraws and the preview is not fetched again.
    if (old.resolved && answer.resolved && old.state === answer.state && old.resolved.etag !== undefined && old.resolved.etag === answer.resolved.etag) return
    entry.snapshot = answer
    emit(entry)
  }

  const send = async (keys: string[]) => {
    const asked = keys.map((key) => entries.get(key)!)
    try {
      const answers = await resolve(asked.map((e) => e.ref))
      pushUp = push !== undefined
      const byKey = new Map(answers.map((a) => [refKey(a.ref), a]))
      for (const key of keys) {
        const found = byKey.get(key)
        apply(key, found ? { state: found.state, resolved: found } : entries.get(key)?.snapshot.resolved ? entries.get(key)!.snapshot : UNREACHABLE)
      }
    } catch {
      pushUp = false
      // A revalidation that fails keeps what was shown; a first load becomes `unreachable`.
      for (const key of keys) apply(key, entries.get(key)?.snapshot.resolved ? entries.get(key)!.snapshot : UNREACHABLE)
    }
  }

  const flush = () => {
    scheduled = false
    const keys = [...queue].filter((key) => entries.has(key))
    queue = new Set()
    for (let i = 0; i < keys.length; i += MAX_PER_CALL) void send(keys.slice(i, i + MAX_PER_CALL))
  }

  const enqueue = (key: string, newer = false) => {
    const entry = entries.get(key)
    if (!entry) return
    if (entry.pending) { if (newer) entry.again = true; return } // `newer`: the source changed after that call went out
    entry.pending = true
    queue.add(key)
    if (!scheduled) {
      scheduled = true
      void Promise.resolve().then(flush)
    }
  }

  const revalidate = (liveOnly: boolean) => {
    for (const [key, entry] of entries) {
      if (entry.listeners.size === 0 || (liveOnly && ![...entry.listeners.values()].includes("live"))) continue
      enqueue(key)
    }
  }
  const onFocus = () => revalidate(false)
  const onTick = () => !pushUp && now.visible() && revalidate(true)
  const onUpdated = (artifact: string) => {
    updated.add(artifact)
    coalesce ??= setTimeout(() => {
      coalesce = undefined
      const ids = updated
      updated = new Set()
      for (const [key, entry] of entries) if ([...entry.listeners.values()].includes("live") && ids.has(entry.ref.artifact) && !entry.ref.origin) enqueue(key, true)
    }, PUSH_COALESCE_MS)
  }

  return {
    /** The snapshot to draw now (loading before the first answer). */
    peek: (ref: ArtifactRef): ResolvedSnapshot => entries.get(refKey(ref))?.snapshot ?? LOADING,
    /** Starts watching a reference; asks for it unless an answer is cached. Returns the stop function. */
    subscribe(ref: ArtifactRef, notify: () => void): () => void {
      const key = refKey(ref)
      let entry = entries.get(key)
      if (!entry) {
        entry = { ref, snapshot: LOADING, pending: false, listeners: new Map() }
        entries.set(key, entry)
      }
      const idle = entry.listeners.size === 0
      entry.listeners.set(notify, ref.mode)
      if (subscribers++ === 0) {
        window.addEventListener("focus", onFocus)
        timer = setInterval(onTick, LIVE_INTERVAL_MS)
        stopPush = push?.(onUpdated)
      }
      if (entry.snapshot === LOADING || idle) enqueue(key) // first ask, or a cached answer shown again: confirm it quietly
      return () => {
        entry!.listeners.delete(notify)
        if (--subscribers === 0) {
          window.removeEventListener("focus", onFocus)
          clearInterval(timer)
          stopPush?.()
          stopPush = undefined
          clearTimeout(coalesce)
          coalesce = undefined
          updated = new Set()
        }
      }
    },
    /** Asks again at once for a reference on screen (Refresh): the cached answer stays shown until the new one arrives. */
    refresh(ref: ArtifactRef) {
      enqueue(refKey(ref), true)
    },
    /** Shows loading again and asks again (the Retry button). */
    retry(ref: ArtifactRef) {
      const key = refKey(ref)
      const entry = entries.get(key)
      if (!entry) return
      entry.snapshot = LOADING
      emit(entry)
      enqueue(key)
    }
  }
}
export type RefStore = ReturnType<typeof createRefStore>

let shared: RefStore | undefined
/** The store of the app, over the engine. */
export const defaultRefStore = (): RefStore => (shared ??= createRefStore((refs) => engine.refs.resolve(refs), undefined, (onUpdated) => subscribeChanges((c) => c.list === "artifacts" && c.id !== undefined && onUpdated(c.id))))

/** One reference, resolved: `state` is "loading" until the first answer, then the engine's state (`unreachable` when the call failed). */
export function useResolvedRef(ref: ArtifactRef, store: RefStore = defaultRefStore()): ResolvedRefResult {
  const key = refKey(ref)
  const current = useRef(ref)
  current.current = ref
  // biome-ignore lint/correctness/useExhaustiveDependencies: the callback reads the latest ref from `current`; `key` and `ref.mode` are the triggers that make useSyncExternalStore resubscribe.
  const subscribe = useCallback((notify: () => void) => store.subscribe(current.current, notify), [store, key, ref.mode])
  const snapshot = useSyncExternalStore(subscribe, () => store.peek(current.current))
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads the latest ref from `current`; `key` makes the action follow the reference it was made for.
  const retry = useCallback(() => store.retry(current.current), [store, key])
  // biome-ignore lint/correctness/useExhaustiveDependencies: same as `retry`.
  const refresh = useCallback(() => store.refresh(current.current), [store, key])
  return useMemo(() => ({ ...snapshot, retry, refresh }), [snapshot, retry, refresh])
}

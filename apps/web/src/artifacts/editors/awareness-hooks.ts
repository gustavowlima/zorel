// The two awareness hooks the grid editors (sheet, table) share: publish this person's cursor/selection while the editor is
// open (and drop it on the way out), and re-render when anybody else's presence changes.
import { useEffect, useState } from "react"
import type { LiveRoom, Presence } from "../shell/types"

type Where = Pick<Presence, "cursor" | "selection">

/** Merges `where` into the local presence (null: none) and removes it when the editor closes. */
export function usePublishPresence(room: LiveRoom | null, where: Where | null) {
  const key = JSON.stringify(where)
  const write = (next: Where | null) => {
    const mine = room?.awareness.states().get(room.doc.clientID)
    if (!room || !mine) return // the shell sets the identity when it joins; without one there is nothing to show
    const { cursor: _cursor, selection: _selection, ...rest } = mine
    room.awareness.setLocal({ ...rest, ...next })
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: `write` and `where` are new objects every render; `key` (the serialised `where`) and `room` are the real triggers.
  useEffect(() => write(where), [room, key])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `write` is a fresh closure each render; the cleanup must run only when the room changes or the editor closes.
  useEffect(() => () => write(null), [room])
}

/** A counter that changes whenever the room's awareness does (a dependency for what is derived from it). */
export function useAwarenessTick(room: LiveRoom | null): number {
  const [tick, setTick] = useState(0)
  useEffect(() => room?.awareness.onChange(() => setTick((n) => n + 1)), [room])
  return tick
}

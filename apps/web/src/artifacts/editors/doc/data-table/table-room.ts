// The live room of an inline table: ONE room per table however many blocks show it. The first block to mount joins, each
// further one only counts, the last to leave closes the socket. The pool is plain (the join function is injected), the hook
// joins through the shell's bridge like the page's own `useRoom` and puts the local person in the room's awareness.
import { joinRoom, type JoinedRoom } from "@zorel/client"
import { useEffect, useMemo, useState } from "react"
import { platform } from "../../../../platform"
import { liveBridgeFor } from "../../../shell/live-bridge"
import type { LiveRoom } from "../../../shell/types"
import { useMe } from "../../../shell/use-room"

export interface RoomPool {
  /** A held room for the artifact; `release` gives it back (once). */
  acquire(id: string): { readonly joined: JoinedRoom; release(): void }
  /** How many tables have an open room (for tests). */
  size(): number
}

export function makePool(join: (id: string) => JoinedRoom): RoomPool {
  const held = new Map<string, { joined: JoinedRoom; count: number }>()
  return {
    acquire(id) {
      const entry = held.get(id) ?? { joined: join(id), count: 0 }
      entry.count++
      held.set(id, entry)
      let released = false
      return {
        joined: entry.joined,
        release() {
          if (released) return
          released = true
          if (--entry.count > 0) return
          held.delete(id)
          entry.joined.destroy()
        }
      }
    },
    size: () => held.size
  }
}

const pool = makePool((id) => joinRoom(id, liveBridgeFor(platform)))

/** The table's room and whether this socket may write; null until the room exists. */
export function useTableRoom(id: string): { room: LiveRoom | null; writable: boolean } {
  const me = useMe()
  const [joined, setJoined] = useState<JoinedRoom | null>(null)
  const [writable, setWritable] = useState(false)
  useEffect(() => {
    const held = pool.acquire(id)
    const sync = () => setWritable(held.joined.writable() && held.joined.status() === "open")
    const off = held.joined.onStatus(sync)
    setJoined(held.joined)
    sync()
    return () => {
      off()
      held.release()
      setJoined(null)
      setWritable(false)
    }
  }, [id])
  useEffect(() => {
    joined?.awareness.setLocal({ kind: "person", id: me.id, name: me.name, hue: me.hue })
  }, [joined, me])
  const room = useMemo<LiveRoom | null>(() => (joined ? { doc: joined.doc, awareness: joined.awareness } : null), [joined])
  return { room, writable }
}

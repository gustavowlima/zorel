// The live room of an artifact (spec 045): joins `/api/live/:id` through the shell's bridge, publishes who the local
// person is (name and hue) on the room's awareness, and says whether the server lets this socket write. The room is
// left when the artifact changes or the shell unmounts. Callers get `null` until the socket object exists; an editor
// with no room (or an empty doc, not synced yet) shows read-only / a skeleton and never seeds content itself.
import { type ArtifactMeta, joinRoom, type JoinedRoom } from "@zorel/client"
import { useEffect, useMemo, useState } from "react"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { liveBridgeFor } from "./live-bridge"
import { teamOnce } from "./team"
import { m } from "./messages"
import type { LiveRoom, Presence } from "./types"

/** The same hue the server gives an id when the client sends none (apps/server live/rooms.ts), so a person keeps a colour. */
export const hueOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

/** The local person for awareness: from the team when this engine has one, otherwise a plain "Person". */
export function useMe(): Pick<Presence, "id" | "name" | "hue"> {
  const { state } = useResource(() => teamOnce(), [])
  const team = state.kind === "ready" ? state.data : undefined
  const id = team?.me.id ?? "me"
  const name = team?.members.find((p) => p.userId === id)?.name ?? m("unknownPerson")
  return useMemo(() => ({ id, name, hue: hueOf(id) }), [id, name])
}

export function useRoom(artifact: Pick<ArtifactMeta, "id">): { room: LiveRoom | null; writable: boolean } {
  const me = useMe()
  const [joined, setJoined] = useState<JoinedRoom | null>(null)
  const [writable, setWritable] = useState(false)
  useEffect(() => {
    const next = joinRoom(artifact.id, liveBridgeFor(platform))
    const sync = () => setWritable(next.writable() && next.status() === "open")
    const off = next.onStatus(sync)
    setJoined(next)
    return () => {
      off()
      next.destroy()
      setJoined(null)
      setWritable(false)
    }
  }, [artifact.id])
  useEffect(() => {
    joined?.awareness.setLocal({ kind: "person", id: me.id, name: me.name, hue: me.hue })
  }, [joined, me])
  const room = useMemo<LiveRoom | null>(() => (joined ? { doc: joined.doc, awareness: joined.awareness } : null), [joined])
  return { room, writable }
}

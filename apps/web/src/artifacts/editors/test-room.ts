// An in-memory live room for editor tests (no socket): documents linked by relaying their updates, one shared presence
// table keyed by client id. What W5 backs with y-protocols, as far as the editors can tell.
import * as Y from "yjs"
import type { LiveRoom, Presence } from "../shell/types"

export const person = (id: string, hue = 200): Presence => ({ kind: "person", id, name: `Person ${id}`, hue })

/** `count` rooms that converge; each client announces itself with a presence. */
export function testRooms(count = 2): LiveRoom[] {
  const presences = new Map<number, Presence>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of listeners) listener()
  }
  const docs = Array.from({ length: count }, () => new Y.Doc())
  docs.forEach((doc, at) => {
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "relay") return
      for (const [to, other] of docs.entries()) if (to !== at) Y.applyUpdate(other, update, "relay")
    })
  })
  return docs.map((doc, at) => {
    presences.set(doc.clientID, person(String(at + 1), at * 90))
    return {
      doc,
      awareness: {
        setLocal: (state) => {
          if (state) presences.set(doc.clientID, state)
          else presences.delete(doc.clientID)
          changed()
        },
        states: () => new Map(presences),
        onChange: (listener) => {
          listeners.add(listener)
          return () => void listeners.delete(listener)
        }
      }
    }
  })
}

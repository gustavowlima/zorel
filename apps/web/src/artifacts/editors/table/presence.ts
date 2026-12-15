// Who else is in the table and where: this editor puts its selected cell (record and field ids, so an insert above moves no
// one) in the room's awareness; the others' cells are drawn with their hue. An agent shows the record it is writing in
// `working.target` (a record id), which colours that whole row.
import { useMemo } from "react"
import type { LiveRoom } from "../../shell/types"
import { useAwarenessTick, usePublishPresence } from "../awareness-hooks"
import type { Cell } from "./use-grid"

export interface Remote {
  readonly key: string
  readonly name: string
  readonly hue: number
  readonly kind: "person" | "agent"
}

interface Where { readonly record: string; readonly field: string }
const isWhere = (v: unknown): v is Where => typeof v === "object" && v !== null && "record" in v && "field" in v

/** Puts the local selection in the awareness while the editor is open; removes it on the way out. */
export const usePublishSelection = (room: LiveRoom | null, sel: Cell | null) =>
  usePublishPresence(room, sel && { selection: { record: sel.record, field: sel.field } })

export interface RemoteCells {
  /** `record:field` of a cell somebody else has selected. */
  readonly cells: ReadonlyMap<string, Remote>
  /** Records an agent is writing. */
  readonly rows: ReadonlyMap<string, Remote>
}

export const cellKey = (record: string, field: string) => `${record}:${field}`

/** The others' selected cells and the rows agents are writing. */
export function useRemote(room: LiveRoom | null): RemoteCells {
  const tick = useAwarenessTick(room)
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick (awareness change) is the trigger; the body reads the room's states
  return useMemo(() => {
    const cells = new Map<string, Remote>()
    const rows = new Map<string, Remote>()
    if (!room) return { cells, rows }
    for (const [id, p] of room.awareness.states()) {
      if (id === room.doc.clientID) continue
      const who = { key: String(id), name: p.name, hue: p.hue, kind: p.kind }
      if (p.working?.target) rows.set(p.working.target, who)
      else if (isWhere(p.selection)) cells.set(cellKey(p.selection.record, p.selection.field), who)
    }
    return { cells, rows }
  }, [room, tick])
}

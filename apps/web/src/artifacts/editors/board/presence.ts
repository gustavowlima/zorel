// Presence on a board (spec 044 Appendix A): what this client tells the others (its pointer in board coordinates and its
// selection) and how the others' states become cursors and work rings. An agent shows as a person does, plus the
// element it is working on; its `working.target` is an element id or alias (several separated by commas).
import { aliasesOf, type Board, center, type Point } from "@zorel/board-core"
import type { LiveRoom, Presence } from "../../shell/types"
import type { RemoteCursor, WorkingMark } from "./renderer"

interface PointerState { x: number; y: number }
const isPoint = (v: unknown): v is PointerState => !!v && typeof v === "object" && Number.isFinite((v as PointerState).x) && Number.isFinite((v as PointerState).y)

/** Tells the room where the pointer is and what is selected; a client that has not joined (no identity yet) says nothing. */
export const announce = (room: LiveRoom, pointer: Point | null, selection: readonly string[]): void => {
  const mine = room.awareness.states().get(room.doc.clientID)
  if (mine) room.awareness.setLocal({ ...mine, cursor: pointer ? { x: pointer.x, y: pointer.y } : undefined, selection: [...selection] })
}

export interface Others { cursors: RemoteCursor[]; working: WorkingMark[]; remote: { ids: string[]; hue: number }[] }

/** The other participants as overlay items. */
export const othersOf = (room: LiveRoom, board: Board): Others => {
  const aliases = aliasesOf(board)
  const ids = new Set(board.elements.map((e) => e.id))
  const byId = new Map(board.elements.map((e) => [e.id, e]))
  const cursors: RemoteCursor[] = []
  const working: WorkingMark[] = []
  const remote: Others["remote"] = []
  for (const [client, p] of room.awareness.states() as ReadonlyMap<number, Presence>) {
    if (client === room.doc.clientID) continue
    const marks = (p.working?.target ?? "").split(",").map((t) => t.trim()).map((t) => (ids.has(t) ? t : aliases.toId.get(t))).filter((t): t is string => !!t)
    for (const id of marks) working.push({ id, hue: p.hue, label: `${p.name} · ${p.working!.action}` })
    if (Array.isArray(p.selection)) {
      const chosen = p.selection.filter((id): id is string => typeof id === "string" && ids.has(id))
      if (chosen.length) remote.push({ ids: chosen, hue: p.hue })
    }
    // An agent with no pointer of its own shows one on the element it works on.
    const at = isPoint(p.cursor) ? p.cursor : marks[0] && byId.get(marks[0]) ? center(byId.get(marks[0])!) : null
    if (at) cursors.push({ x: at.x, y: at.y, name: p.name, hue: p.hue, kind: p.kind })
  }
  return { cursors, working, remote }
}

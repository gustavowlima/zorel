// The room a board opens in. With a live room (edit access) it is that room. Without one (a viewer, no socket yet) the
// board opens from the current saved version into a local doc, read-only: the same editor draws it, so a person can
// still look, pan and send a selection to the agent.
import { type Board, emptyBoard, parseBoard } from "@zorel/board-core"
import type { ArtifactMeta } from "@zorel/client"
import { useMemo } from "react"
import * as Y from "yjs"
import { useResource } from "../../../state/resource"
import { artifactBytes } from "../../shell/bytes"
import type { LiveRoom } from "../../shell/types"
import { writeBoard } from "./scene-sync"

const noAwareness: LiveRoom["awareness"] = { setLocal: () => {}, states: () => new Map(), onChange: () => () => {} }

/** A local, read-only room holding `board`. */
export const localRoom = (board: Board): LiveRoom => {
  const doc = new Y.Doc()
  writeBoard(doc, emptyBoard(), board, "load")
  return { doc, awareness: noAwareness }
}

export interface BoardSource { room: LiveRoom; forceReadOnly: boolean; notice?: string }

const load = async (artifact: ArtifactMeta): Promise<BoardSource> => {
  const bytes = new Uint8Array(await artifactBytes(artifact.id))
  if (!bytes.length) return { room: localRoom(emptyBoard()), forceReadOnly: true }
  const parsed = parseBoard(new TextDecoder().decode(bytes))
  return { room: localRoom(parsed.board), forceReadOnly: true, ...(parsed.notice ? { notice: parsed.notice } : {}) }
}

/** The live room when there is one; otherwise the saved version, loaded once. */
export function useBoardSource(artifact: ArtifactMeta, room: LiveRoom | null) {
  const live = useMemo<BoardSource | null>(() => (room ? { room, forceReadOnly: false } : null), [room])
  const saved = useResource(() => (live ? Promise.resolve(live) : load(artifact)))
  return live ? ({ kind: "ready", data: live } as const) : saved.state
}

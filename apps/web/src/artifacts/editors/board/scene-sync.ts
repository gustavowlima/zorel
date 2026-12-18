// The board in Yjs: the layout (`elements`, `meta`, the fractional `z`) lives in `@zorel/board-core/yjs`, shared with the
// server adapter. This file only fixes the origin of this client's own writes and adds the editor's undo manager.
import type { Board } from "@zorel/board-core"
import * as core from "@zorel/board-core/yjs"
import * as Y from "yjs"

/** The origin of this client's own writes: the undo manager tracks it, so remote and agent writes are never undone by the person. */
export const LOCAL = "local"

export { between, readBoard } from "@zorel/board-core/yjs"

export const writeBoard = (doc: Y.Doc, before: Board, after: Board, origin: unknown = LOCAL): void => core.writeBoard(doc, before, after, origin)
export const restack = (doc: Y.Doc, ids: readonly string[], where: "front" | "back"): void => core.restack(doc, ids, where, LOCAL)

/** Calls back after any change to the doc, local or remote. Returns the unsubscribe. */
export const observeBoard = (doc: Y.Doc, onChange: () => void): (() => void) => {
  doc.on("update", onChange)
  return () => doc.off("update", onChange)
}

export const undoManagerOf = (doc: Y.Doc): Y.UndoManager =>
  new Y.UndoManager([core.elementsOf(doc), core.metaOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 500 })

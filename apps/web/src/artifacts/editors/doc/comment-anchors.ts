// Comment anchors of a document (spec 044, comments.md section 2): a text range is two Yjs relative positions (base64), so it
// follows concurrent edits by itself. This file is the pure part: a selection to an anchor, and an anchor to where it is now
// (or why it is nowhere). It reads the sync plugin's binding, so it works on any editor state bound to a room, read-only or not.
import type { EditorState } from "@tiptap/pm/state"
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from "@tiptap/y-tiptap"
import type { Anchor } from "@zorel/client"
import { ANCHOR_VERSION } from "@zorel/comment-core"
import { MAX_QUOTE } from "@zorel/client"
import * as Y from "yjs"

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** Where an anchor is in the editor now:
 * a range of this page; `{ field }` another page's fragment (the person has to open it); `pending` the room has not brought
 * the text yet (never an orphan: the engine must not be told anything); `gone` the text was deleted; `unplaced` the anchor has
 * no text range (a block anchor, phase 2). */
export type Place = { readonly from: number; readonly to: number } | { readonly field: string } | "pending" | "gone" | "unplaced"

const isRange = (place: Place): place is { from: number; to: number } => typeof place === "object" && "from" in place

/** The anchor of the selected text, with what it said (a quote for the list and for when it is orphaned), or null. */
export function rangeAnchor(state: EditorState): Anchor | null {
  const sync = ySyncPluginKey.getState(state)
  const { from, to, empty } = state.selection
  if (!sync?.binding || empty || "node" in state.selection) return null
  const point = (pos: number) => toBase64(Y.encodeRelativePosition(absolutePositionToRelativePosition(pos, sync.type, sync.binding.mapping)))
  const quote = state.doc.textBetween(from, to, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE)
  return { kind: "document", v: ANCHOR_VERSION, range: { start: point(from), end: point(to) }, ...(quote && { quote }) }
}

const isDeleted = (type: Y.AbstractType<unknown>) => {
  for (let at: Y.AbstractType<unknown> | null = type; at?._item; at = at._item.parent as Y.AbstractType<unknown> | null) if (at._item.deleted) return true
  return false
}
const rootOf = (type: Y.AbstractType<unknown>) => {
  let at = type
  while (at._item) at = at._item.parent as Y.AbstractType<unknown>
  return at
}

export function placeOf(state: EditorState, anchor: Anchor): Place {
  const sync = ySyncPluginKey.getState(state)
  if (anchor.kind !== "document" || !anchor.range) return "unplaced"
  if (!sync?.binding) return "pending"
  let start: Y.RelativePosition, end: Y.RelativePosition
  try {
    start = Y.decodeRelativePosition(fromBase64(anchor.range.start))
    end = Y.decodeRelativePosition(fromBase64(anchor.range.end))
  } catch {
    return "gone"
  }
  const known = (pos: Y.RelativePosition) => !pos.item || Y.getState(sync.doc.store, pos.item.client) > pos.item.clock
  if (!known(start) || !known(end)) return "pending"
  const a = relativePositionToAbsolutePosition(sync.doc, sync.type, start, sync.binding.mapping)
  const b = relativePositionToAbsolutePosition(sync.doc, sync.type, end, sync.binding.mapping)
  if (a === null || b === null) {
    // Not in this page's fragment: either another page has it, or the text (its paragraph) is gone.
    const abs = Y.createAbsolutePositionFromRelativePosition(start, sync.doc)
    if (!abs || isDeleted(abs.type)) return "gone"
    const root = rootOf(abs.type)
    const field = [...sync.doc.share].find(([, type]) => type === root)?.[0]
    return field !== undefined && root !== sync.type ? { field } : "gone"
  }
  const size = state.doc.content.size
  const from = Math.max(0, Math.min(a, b, size))
  const to = Math.max(0, Math.min(Math.max(a, b), size))
  // A range with nothing left between its ends: the text it was about was deleted.
  return from >= to ? "gone" : { from, to }
}

/** Where the range starts (for "sort by position"), or undefined when it is not in this page. */
export const rankOf = (state: EditorState, anchor: Anchor): number | undefined => {
  const place = placeOf(state, anchor)
  return isRange(place) ? place.from : undefined
}
export { isRange }

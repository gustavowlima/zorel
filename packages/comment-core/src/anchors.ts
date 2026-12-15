// Anchors per kind (comments.md section 2): one dictionary, `ANCHORS[kind]`, never a chain on the kind. An anchor is an address:
// it follows the content by ids (Yjs relative positions, element ids), is validated here so a client or an agent cannot
// invent one, and says in words where it points. Documents, boards, sheets (row/col ids) and tables (record/field ids) are all anchored by ids.
import type { Anchor } from "@zorel/contracts/comments"
import { MAX_QUOTE } from "@zorel/contracts/comments"
import * as Y from "yjs"

export type AnchorKind = Anchor["kind"]
export const ANCHOR_VERSION = 1

export type AnchorCheck = { readonly ok: true; readonly anchor: Anchor } | { readonly ok: false; readonly code: "anchor_invalid" | "anchor_unsupported"; readonly message: string }

export interface AnchorKindRules<K extends AnchorKind = AnchorKind> {
  /** The anchor as the kind stores it (extra fields dropped, the quote cut), or why it cannot be one. */
  validate(anchor: Extract<Anchor, { kind: K }>): AnchorCheck
  /** Where it points, in words an agent or a list can show (the quote when there is one). */
  label(anchor: Extract<Anchor, { kind: K }>): string
  /** What identifies the place, so threads on the same place group and an agent can filter by it. */
  key(anchor: Extract<Anchor, { kind: K }>): string
}

const invalid = (message: string): AnchorCheck => ({ ok: false, code: "anchor_invalid", message })
const ID = /^[A-Za-z0-9_.:@/+=-]{1,128}$/ // element, frame and block ids: the characters ids are made of, never markup
const B64 = /^[A-Za-z0-9+/]+={0,2}$/
const MAX_POSITION_BYTES = 256
const COORD_LIMIT = 1e7

const quoteOf = (a: { readonly quote?: string | undefined }) => (a.quote === undefined ? {} : { quote: a.quote.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE) })
const said = (a: { readonly quote?: string | undefined }, fallback: string) => (a.quote ? `"${a.quote}"` : fallback)

/** A Yjs relative position as base64: it must decode, and encode back to the same bytes (so garbage that happens to decode is refused). */
const position = (text: string): boolean => {
  if (!B64.test(text) || text.length % 4 !== 0) return false
  try {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) // atob/btoa, not Buffer: the web uses this too
    if (bytes.length === 0 || bytes.length > MAX_POSITION_BYTES) return false
    return btoa(String.fromCharCode(...Y.encodeRelativePosition(Y.decodeRelativePosition(bytes)))) === text
  } catch {
    return false
  }
}

export const ANCHORS: { readonly [K in AnchorKind]: AnchorKindRules<K> } = {
  document: {
    validate: (a) => {
      if ((a.range === undefined) === (a.block === undefined)) return invalid("A document comment points at a text range or at one block, not both and not neither.")
      if (a.block !== undefined) return ID.test(a.block) ? { ok: true, anchor: { kind: "document", v: ANCHOR_VERSION, block: a.block, ...quoteOf(a) } } : invalid("The block id is not valid.")
      const { start, end } = a.range!
      return position(start) && position(end) ? { ok: true, anchor: { kind: "document", v: ANCHOR_VERSION, range: { start, end }, ...quoteOf(a) } } : invalid("The text range is not a valid position in the document.")
    },
    label: (a) => said(a, a.block ? `block ${a.block}` : "a text range"),
    key: (a) => (a.block !== undefined ? `block:${a.block}` : `range:${a.range?.start}:${a.range?.end}`)
  },
  board: {
    validate: (a) => {
      if (a.element !== undefined && a.frame !== undefined) return invalid("A board comment points at an element or a frame, not both.")
      if (a.element === undefined && a.frame === undefined && a.point === undefined) return invalid("A board comment needs an element, a frame or a point.")
      for (const id of [a.element, a.frame]) if (id !== undefined && !ID.test(id)) return invalid("The element or frame id is not valid.")
      if (a.point && (Math.abs(a.point.x) > COORD_LIMIT || Math.abs(a.point.y) > COORD_LIMIT)) return invalid("The point is outside the board.")
      // An id that no longer exists is tolerated here (the element may have just been drawn): the thread is orphaned later, never refused.
      return { ok: true, anchor: { kind: "board", v: ANCHOR_VERSION, ...(a.element !== undefined && { element: a.element }), ...(a.frame !== undefined && { frame: a.frame }), ...(a.point && { point: { x: a.point.x, y: a.point.y } }), ...quoteOf(a) } }
    },
    label: (a) => said(a, a.element ? `element ${a.element}` : a.frame ? `frame ${a.frame}` : "a point on the board"),
    key: (a) => (a.element !== undefined ? `element:${a.element}` : a.frame !== undefined ? `frame:${a.frame}` : `point:${a.point?.x},${a.point?.y}`)
  },
  sheet: {
    validate: (a) => {
      if (![a.tab, a.row, a.col, a.rowEnd, a.colEnd].every((id) => id === undefined || ID.test(id))) return invalid("The tab, row or column id is not valid.")
      if ((a.rowEnd === undefined) !== (a.colEnd === undefined)) return invalid("A range of cells needs both its last row and its last column.")
      // An id that no longer exists is tolerated here (the row may have just been added): the thread is orphaned later, never refused.
      return { ok: true, anchor: { kind: "sheet", v: ANCHOR_VERSION, tab: a.tab, row: a.row, col: a.col, ...(a.rowEnd !== undefined && a.colEnd !== undefined && { rowEnd: a.rowEnd, colEnd: a.colEnd }), ...quoteOf(a) } }
    },
    label: (a) => said(a, a.rowEnd !== undefined ? "a range of cells" : "a cell"),
    key: (a) => `${a.rowEnd !== undefined ? "range" : "cell"}:${a.tab}:${a.row}:${a.col}${a.rowEnd !== undefined ? `:${a.rowEnd}:${a.colEnd}` : ""}`
  },
  table: {
    validate: (a) => {
      if (!ID.test(a.record) || (a.field !== undefined && !ID.test(a.field))) return invalid("The record or field id is not valid.")
      return { ok: true, anchor: { kind: "table", v: ANCHOR_VERSION, record: a.record, ...(a.field !== undefined && { field: a.field }), ...quoteOf(a) } }
    },
    label: (a) => said(a, a.field ? "a cell of a record" : "a record"),
    key: (a) => `record:${a.record}${a.field ? `:${a.field}` : ""}`
  }
}

/** The rules of an anchor's own kind. The anchor must be for the artifact's kind (a document's comment is not a board's). */
export const validateAnchor = (artifactKind: string, anchor: Anchor): AnchorCheck => {
  if (!Object.hasOwn(ANCHORS, artifactKind)) return { ok: false, code: "anchor_unsupported", message: "This kind of file has no comments." }
  if (anchor.kind !== artifactKind) return invalid(`This is a ${artifactKind}: a ${anchor.kind} anchor does not belong to it.`)
  return (ANCHORS[anchor.kind] as AnchorKindRules).validate(anchor)
}

export const anchorLabel = (anchor: Anchor): string => (ANCHORS[anchor.kind] as AnchorKindRules).label(anchor)
export const anchorKey = (anchor: Anchor): string => `${anchor.kind}/${(ANCHORS[anchor.kind] as AnchorKindRules).key(anchor)}`

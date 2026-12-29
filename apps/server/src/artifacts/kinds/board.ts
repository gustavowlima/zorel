// The board kind (spec 044 Appendix A): the live state is a Yjs doc, the saved version is the `zorel-board` JSON, the
// preview is an SVG. The semantic ops and the outline come from board-core; this file only maps the scene to Yjs.
import { applyOps, type Board, type BoardElement, type Created, type Stacked, diffBoards, elementText, emptyBoard, outline, overview, parseBoard, serialize, toSvg } from "@zorel/board-core"
import type { BoardOp } from "@zorel/contracts/board"
import { Effect } from "effect"
import { between, docVersion, elementsOf, metaOf, readBoard, restack, writeBoard } from "@zorel/board-core/yjs"
import * as Y from "yjs"
import { validateAnchor } from "@zorel/comment-core"
import { type Applied, type Author, type KindAdapter, OpError, type OutlineQuery } from "./types"

// The Yjs layout and the fractional z live in board-core (`@zorel/board-core/yjs`), shared with the web editor; the rest of
// the server reaches them through this file.
export { between, docVersion, readBoard, writeBoard }

const originOf = (who: Author) => `${who.type}:${who.id}`

const summary = (before: Board, after: Board, { created, stack }: { created: ReadonlyArray<Created>; stack: ReadonlyArray<Stacked> }): string => {
  const changes = diffBoards("", before, after).changes
  const n = (f: (c: (typeof changes)[number]) => boolean) => changes.filter(f).length
  const parts = [
    created.length ? `added ${created.map((c) => (c.key === undefined ? c.alias : `${c.key} = ${c.alias}`)).join(", ")}` : "",
    n((c) => !!c.before && !!c.after) ? `changed ${n((c) => !!c.before && !!c.after)}` : "",
    stack.length ? `moved ${stack.length} in the stack` : "",
    n((c) => !c.after) ? `deleted ${n((c) => !c.after)}` : ""
  ].filter(Boolean)
  return parts.join("; ") || "no change"
}

// kind "arrow" has no element rows: keep the header and the arrows line of the unfiltered outline.
const outlineOf = (board: Board, q: OutlineQuery, textMax: number): string => {
  const f = { textMax, ...(q.positions ? { positions: true } : {}), ...(q.embeds ? { embeds: q.embeds } : {}), ...(q.section ? { frame: q.section } : {}), ...(q.text ? { text: q.text } : {}), ...(q.limit ? { limit: q.limit } : {}) }
  if (q.kind !== "arrow") return outline(board, { ...f, ...(q.kind ? { kind: q.kind as BoardElement["type"] } : {}) })
  return outline(board, { textMax }).split("\n").filter((l, i) => i === 0 || l.startsWith("arrows:")).join("\n")
}

const MAX_CHARS = 8000
/** What fits: the texts as they are, else shortened, else (nothing asked for in particular) a map of the board. */
const textOf = (board: Board, q: OutlineQuery): string => {
  const max = q.maxChars ?? MAX_CHARS
  if (q.element) return (elementText(board, q.element, { ...(q.embeds ? { embeds: q.embeds } : {}), ...(q.positions ? { positions: true } : {}) }) ?? `There is no ${q.element} on this board.`).slice(0, max)
  let text = ""
  for (const textMax of [400, 80]) {
    text = outlineOf(board, q, textMax)
    if (text.length <= max) return text
  }
  if (!q.section && !q.text && !q.kind) text = overview(board)
  return text.length > max ? `${text.slice(0, max)}… (cut: ask for one frame, a text or a kind)` : text
}

export const boardAdapter: KindAdapter<"board"> = {
  kind: "board",
  validateAnchor: (anchor) => validateAnchor("board", anchor),
  empty() {
    const doc = new Y.Doc()
    metaOf(doc).set("background", emptyBoard().background)
    return Y.encodeStateAsUpdate(doc)
  },
  toSnapshot: (doc) => ({ bytes: new TextEncoder().encode(serialize(readBoard(doc))), contentType: "application/json" }),
  outline: (doc, q) => `${textOf(readBoard(doc), q)}\nversion ${docVersion(doc)}`,
  fromSnapshot(doc, bytes, who) {
    return Effect.suspend(() => {
      let board: Board
      try {
        board = parseBoard(new TextDecoder().decode(bytes)).board
      } catch {
        return Effect.fail(new OpError("The saved version could not be read."))
      }
      // A restore replaces the scene (z order included): clear it, then write every element as new.
      const origin = originOf(who)
      doc.transact(() => {
        const els = elementsOf(doc)
        for (const id of [...els.keys()]) els.delete(id)
        writeBoard(doc, emptyBoard(), board, origin)
      }, origin)
      return Effect.void
    })
  },
  apply(doc, ops: ReadonlyArray<BoardOp>, who): Effect.Effect<Applied, OpError> {
    return Effect.suspend(() => {
      const before = readBoard(doc)
      const r = applyOps(before, ops)
      if (!r.ok) return Effect.fail(new OpError(`${r.error.code}: ${r.error.message}${r.error.index >= 0 ? ` (operation ${r.error.index + 1})` : ""}`, textOf(before, {})))
      doc.transact(() => {
        writeBoard(doc, before, r.board, originOf(who))
        for (const s of r.stack) restack(doc, [s.id], s.where, originOf(who))
      }, originOf(who))
      return Effect.succeed({ version: docVersion(doc), summary: summary(before, r.board, r) })
    })
  },
  // A card preview draws the canvas as the editor does (dark) on a full-bleed canvas of the paper's aspect, never smaller than a page so a lone shape is not zoomed to fill.
  preview: (doc) => Effect.sync(() => ({ svg: toSvg(readBoard(doc), 32, { dark: true, min: { w: 480, h: 320 }, aspect: 1.5 }) }))
}


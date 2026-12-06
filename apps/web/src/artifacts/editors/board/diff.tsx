// What the version drawer shows for a board version: the board as it was (an SVG from board-core) and what changed since
// the version before it, counted. The first version has nothing to compare with.
import { BoardFormatError, type Board, diffBoards, emptyBoard, parseBoard, toSvg } from "@zorel/board-core"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { m } from "./messages"

const read = (s: Snapshot): Board | null => {
  if (!s.bytes.length) return emptyBoard()
  try { return parseBoard(new TextDecoder().decode(s.bytes)).board } catch (e) { if (e instanceof BoardFormatError) return null; throw e }
}

/** Counts of added, changed and removed elements between two versions. */
export const countChanges = (from: Board, to: Board) => {
  const changes = diffBoards("", from, to).changes
  return { added: changes.filter((c) => !c.before).length, changed: changes.filter((c) => c.before && c.after).length, removed: changes.filter((c) => !c.after).length }
}

export function BoardDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const view = useMemo(() => {
    const after = read(to)
    const before = read(from)
    return after ? { svg: toSvg(after), counts: before ? countChanges(before, after) : null, first: from.n === 0 } : null
  }, [from, to])
  if (!view) return <p role="alert" className="brd-diff-note">{m("diffUnreadable")}</p>
  const { added, changed, removed } = view.counts ?? { added: 0, changed: 0, removed: 0 }
  const parts = [added && m("diffAdded", { count: added }), changed && m("diffChanged", { count: changed }), removed && m("diffRemoved", { count: removed })].filter(Boolean)
  return (
    <div className="brd-diff">
      <p className="brd-diff-note">{view.first ? m("diffFirst") : parts.length ? parts.join(" · ") : m("diffSame")}</p>
      {/* The SVG is made by board-core from the saved scene (text escaped there); it is shown as an image, never as markup in the page. */}
      <img className="brd-diff-img" alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(view.svg)}`} />
    </div>
  )
}

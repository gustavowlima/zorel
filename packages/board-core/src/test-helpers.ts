import type { BoardOp } from "@zorel/contracts/board"
import { applyOps, type Board, emptyBoard } from "./index.ts"

export const ids = (p = "id"): (() => string) => { let i = 0; return () => `${p}${++i}` }

/** Applies a batch to a board and fails the test on error. */
let calls = 0
export const run = (board: Board, ops: BoardOp[], newId = ids(`r${++calls}-`)): Board => {
  const r = applyOps(board, ops, newId)
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
  return r.board
}

export const demo = (): Board =>
  run(emptyBoard(), [
    { op: "add", type: "frame", text: "Ideias" },
    { op: "add", type: "frame", text: "Fazendo", at: { place: "near", target: "f1" } },
    { op: "add", type: "note", text: "Login social", at: { place: "inside", target: "f1" } },
    { op: "add", type: "note", text: "Exportar PDF", at: { place: "inside", target: "f1" } },
    { op: "add", type: "note", text: "Quadro ao vivo", at: { place: "inside", target: "f2" } },
    { op: "connect", from: "n1", to: "n3", label: "depende" }
  ], ids("d"))

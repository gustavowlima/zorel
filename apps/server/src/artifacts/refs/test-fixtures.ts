// Saved bytes the refs tests share: a board with two frames, a document with headings, and the shape of an embed.
import { applyOps, emptyBoard, serialize } from "@zorel/board-core"
import type { ArtifactRef } from "@zorel/contracts/refs"

const enc = (s: string) => new TextEncoder().encode(s)

export const boardBytes = (): Uint8Array => {
  let n = 0
  const r = applyOps(emptyBoard(), [
    { op: "add", type: "frame", text: "Ideas" },
    { op: "add", type: "frame", text: "Doing", at: { place: "near", target: "f1" } },
    { op: "add", type: "note", text: "Social login", at: { place: "inside", target: "f1" } },
    { op: "add", type: "note", text: "Live board", at: { place: "inside", target: "f2" } }
  ], () => `e${++n}`)
  if (!r.ok) throw new Error(r.error.message)
  return enc(serialize(r.board))
}
/** Ids of the frames (the note ids are e3, e4) in `boardBytes()`. */
export const FRAMES = ["e1", "e2"] as const

export const DOC_TEXT = "intro line\n\n# Goals\n\nfirst goal\n\n## Detail\n\nmore text\n\n# Next\n\nlater\n"
export const docBytes = (): Uint8Array => enc(DOC_TEXT)

export const refJson = (artifact: string, target?: ArtifactRef["target"]): ArtifactRef => ({ artifact, mode: "card", ...(target && { target }) })
export const boardWithEmbeds = (...refs: Array<ReturnType<typeof refJson>>): Uint8Array =>
  enc(JSON.stringify({ format: "zorel-board", version: 1, background: "default", elements: refs.map((ref, i) => ({ id: `x${i}`, type: "embed", ref })) }))

import type { Segment } from "@zorel/client"
import { expect, test } from "vitest"
import { speakersOf, transcriptText, turnsOf } from "./meeting-transcript"

const said = (seq: number, speaker: string | null, text: string): Segment => ({ meetingId: "call", seq, startMs: seq * 10_000, endMs: seq * 10_000 + 9000, speaker, text, gap: false })
const gap = (seq: number): Segment => ({ ...said(seq, null, ""), gap: true })
const seqs = (segments: Segment[]) => turnsOf(segments).map((turn) => turn.map(({ seq }) => seq))

test("one person's consecutive speech is one turn, and consecutive gaps one gap", () => {
  expect(seqs([said(0, "Lia", "a"), said(1, "Lia", "b"), said(2, "Caio", "c"), gap(3), gap(4), said(5, "Caio", "d")])).toEqual([[0, 1], [2], [3, 4], [5]])
})

test("a segment left out by a search and an unnamed voice start another turn", () => {
  expect(seqs([said(0, "Lia", "a"), said(2, "Lia", "b"), said(3, null, "c"), said(4, null, "d")])).toEqual([[0], [2], [3], [4]])
})

test("the copied transcript says who spoke", () => {
  expect(transcriptText([said(0, "Lia", "Bom dia."), said(1, null, "Oi."), gap(2)])).toBe("[00:00] Lia: Bom dia.\n[00:10] Unknown speaker: Oi.\n[00:20] no intelligible audio here")
})

test("speakers are listed once, in the order they first spoke", () => {
  expect(speakersOf([said(0, "Lia", "a"), gap(1), said(2, null, "x"), said(3, "Caio", "b"), said(4, "Lia", "c")])).toEqual(["Lia", "Caio"])
})

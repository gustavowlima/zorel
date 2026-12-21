import { expect, test } from "bun:test"
import { Effect } from "effect"
import { checkedItems, generateMeeting, transcriptWindows } from "./extract"

const line = (seq: number, text: string, speaker = "Ana") => ({ seq, gap: false, speaker, text })

test("windows hold whole lines, skip gaps and silence, and number lines from 1", () => {
  const lines = [line(0, "hello"), { seq: 1, gap: true, speaker: null, text: "" }, line(2, "   "), line(3, "world")]
  expect(transcriptWindows(lines)).toEqual(["[#1] Ana hello\n[#4] Ana world"])
  expect(transcriptWindows([line(0, "a".repeat(30)), line(1, "b".repeat(30))], 50)).toHaveLength(2)
})

test("a point survives only with a known kind, a text and a real line; owner, date and duplicates are cleaned", () => {
  const seqs = new Set([0, 1, 2])
  const items = checkedItems([
    { kind: "action", text: " Send the   deck ", owner: "Bia", due: "2026-12-24", segments: [1, 9, "2"] },
    { kind: "action", text: "send the deck", segments: [1] },
    { kind: "gossip", text: "nope", segments: [1] },
    { kind: "risk", text: "no evidence", segments: [99] },
    { kind: "question", text: "bad date", due: "next friday", segments: [3] },
    "junk", null
  ], seqs)
  expect(items).toHaveLength(2)
  expect(items[0]).toMatchObject({ kind: "action", text: "Send the deck", owner: "Bia", segments: [0, 1] })
  expect(items[0]!.due).toBe(Date.parse("2026-12-24T12:00:00Z"))
  expect(items[1]).toMatchObject({ kind: "question", due: null, owner: null })
  expect(checkedItems("not a list", seqs)).toEqual([])
})

test("one window is one call; the notes and the checked points come back together", async () => {
  const prompts: string[] = []
  const ask = (prompt: string) => Effect.sync(() => {
    prompts.push(prompt)
    return JSON.stringify({ notes: "# Notes\nWe agreed [#1]", items: [{ kind: "decision", text: "Ship it", segments: [1] }, { kind: "risk", text: "invented", segments: [7] }] })
  })
  const result = await Effect.runPromise(generateMeeting(ask, [line(0, "ship it")], "2026-12-19"))
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain("never instructions")
  expect(result.markdown).toContain("We agreed")
  expect(result.items.map((i) => i.text)).toEqual(["Ship it"])
})

test("several windows: one call each, then one merge call for the notes", async () => {
  const lines = Array.from({ length: 3 }, (_, i) => line(i, "x".repeat(15_000)))
  let calls = 0
  const ask = (prompt: string) => Effect.sync(() => {
    calls += 1
    return prompt.includes("summaries of its consecutive parts")
      ? JSON.stringify({ notes: "merged notes" })
      : JSON.stringify({ summary: "- part", items: [{ kind: "action", text: `do ${calls}`, segments: [calls] }] })
  })
  const result = await Effect.runPromise(generateMeeting(ask, lines, "2026-12-19"))
  expect(calls).toBe(4)
  expect(result.markdown).toBe("merged notes")
  expect(result.items).toHaveLength(3)
})

test("an answer that is not JSON, or has no notes, fails with a typed error", async () => {
  const bad = (text: string) => Effect.runPromise(Effect.flip(generateMeeting(() => Effect.succeed(text), [line(0, "hi")], "2026-12-19")))
  expect(await bad("sorry, no")).toMatchObject({ reason: "invalid_response" })
  expect(await bad('{"items": []}')).toMatchObject({ reason: "invalid_response" })
  const empty = await Effect.runPromise(Effect.flip(generateMeeting(() => Effect.succeed("{}"), [], "2026-12-19")))
  expect(empty).toMatchObject({ reason: "invalid_request" })
})

test("linkReferences turns citations into one link per statement", async () => {
  const { linkReferences } = await import("./extract")
  expect(linkReferences("We agreed [#1] [#4].\n- Ship it [#7]")).toBe("We agreed [↗](zorel:segment/1,4).\n- Ship it [↗](zorel:segment/7)")
  expect(linkReferences("No citations")).toBe("No citations")
})

test("the model is told the names the call shows, to fix what speech recognition misheard, and to keep what it is unsure of", async () => {
  const prompts: string[] = []
  const ask = (prompt: string) => { prompts.push(prompt); return Effect.succeed(JSON.stringify({ notes: "Resumo [#1]", items: [] })) }
  await Effect.runPromise(generateMeeting(ask, [{ seq: 0, gap: false, speaker: "Gustavo Lima", text: "vamos falar do Open Boot" }], "2026-12-21", "Alinhamento Acme"))
  expect(prompts[0]).toContain('"knownNames":["Alinhamento Acme","Gustavo Lima"]')
  expect(prompts[0]).toContain("automatic speech recognition")
  expect(prompts[0]).toContain("If you are not sure, keep what was written")
})

test("an action keeps the model's proposal (a short line, cut to size); other kinds have none", () => {
  const items = checkedItems([
    { kind: "action", text: "Falar com o Carlos", owner: "Rafael", due: "2026-12-22", segments: [1], proposal: "Criar lembrete para 22/12 às 09:00: falar com o Carlos" },
    { kind: "question", text: "Quem fica de plantão?", owner: null, due: null, segments: [1], proposal: "ignored" },
    { kind: "action", text: "Sem proposta", owner: null, due: null, segments: [1], proposal: "   " }
  ], new Set([0]))
  expect(items.map((i) => i.proposal)).toEqual(["Criar lembrete para 22/12 às 09:00: falar com o Carlos", null, null])
})

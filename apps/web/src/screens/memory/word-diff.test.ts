import { expect, test } from "vitest"
import { wordDiff } from "./word-diff"

const TAIL = "; if another agent is needed, the agent suggests adding it, and if the user doesn't, it does the work itself."

test("only what was added is marked, and the rest of a long sentence stays as it was", () => {
  expect(wordDiff(`Agents hand work only to members of the chat${TAIL}`, `Agents hand work only to members of the chat, or to themselves (in its own chat)${TAIL}`)).toEqual([
    { kind: "same", text: "Agents hand work only to members of the chat" },
    { kind: "add", text: ", or to themselves (in its own chat)" },
    { kind: "same", text: TAIL }
  ])
})

test("neighbouring words change as one piece, the old ones before the new", () => {
  expect(wordDiff("Prefere reuniões de manhã, antes das 11h, e nada na sexta.", "Prefere reuniões de tarde, depois das 14h, e nada na sexta.")).toEqual([
    { kind: "same", text: "Prefere reuniões de " },
    { kind: "del", text: "manhã, antes" },
    { kind: "add", text: "tarde, depois" },
    { kind: "same", text: " das " },
    { kind: "del", text: "11h" },
    { kind: "add", text: "14h" },
    { kind: "same", text: ", e nada na sexta." }
  ])
})

test.each([
  ["Runs on Zorel 0.7.0 today", "Runs on Zorel 0.8.0"],
  ["Ships on Friday after review", "Ships on Friday, always after review!"],
  ["a b c d e f", "b c x d e f g"],
  ["same text here", "same  text\nhere"]
])("what stayed and what was added always read as the new sentence: %s", (before, after) => {
  const parts = wordDiff(before, after)!
  expect(parts.filter((part) => part.kind !== "del").map((part) => part.text).join("")).toBe(after.replace(/\s+/g, " "))
  expect(parts.filter((part) => part.kind === "add").every((part) => part.text === part.text.trim())).toBe(true)
})

test("two mostly different sentences have no word diff", () => {
  expect(wordDiff("The team ships on Fridays.", "Releases need a changelog entry and a green build before anyone tags them.")).toBeNull()
  expect(wordDiff("Uses Linux", "Prefers macOS")).toBeNull()
})

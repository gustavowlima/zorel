import { expect, test } from "vitest"
import { readDraft, readQueue, writeDraft, writeQueue } from "./drafts"
import {
  MAX_FILES,
  MAX_FILE_BYTES,
  admit,
  callable,
  handleOf,
  handleSpans,
  isPicture,
  joinsTurn,
  joining,
  mentions,
  rank,
  toJoin,
  triggerAt,
  type MenuOption,
  type MentionAgent
} from "./rules"

const icon = { kind: "icon", icon: "file" } as const
const option = (id: string, label: string): MenuOption => ({ id, label, mark: icon })

test("triggers open where the cursor is", () => {
  expect(triggerAt("hi @at", 6)).toEqual({ trigger: "mention", start: 3, query: "at" })
  expect(triggerAt("mail me@x", 9)).toBeUndefined() // not after a space
  // # and $ are text: "post com #promoção", "R$ 50".
  expect(triggerAt("post com #promo", 15)).toBeUndefined()
  expect(triggerAt("R$ 50 ok $sk", 12)).toBeUndefined()
  // / opens the commands only at a line's start.
  expect(triggerAt("/comp", 5)?.query).toBe("comp")
  expect(triggerAt("a /comp", 7)).toBeUndefined()
  expect(triggerAt("a\n/new", 6)?.trigger).toBe("command")
})

test("a handle is a mention only as a word of its own", () => {
  // "@at" is not inside "@atlas"; a handle after a letter ("mail@atlas") and a skill's "$" are not a mention.
  expect(handleSpans("oi @atlas, e @at", "@", "atlas")).toEqual([[3, 9]])
  expect(handleSpans("mail@atlas", "@", "atlas")).toEqual([])
  expect(handleSpans("$atlas", "@", "atlas")).toEqual([])
  expect(handleSpans("@atlas", "@", "")).toEqual([])
  // A handle that goes on with "-", "_" or a word after a "." is another handle; a "." that ends a sentence is not.
  expect(handleSpans("@tech-leader", "@", "tech")).toEqual([])
  expect(handleSpans("@tech_x", "@", "tech")).toEqual([])
  expect(handleSpans("@tech.leader", "@", "tech")).toEqual([])
  expect(handleSpans("@tech-leader", "@", "tech-leader")).toEqual([[0, 12]])
  expect(handleSpans("fale com @tech.", "@", "tech")).toEqual([[9, 14]])
})

test("options rank by handle, then name", () => {
  const ranked = rank([option("rosa", "Rosa"), option("atlas", "Atlas"), option("nova", "Nova Atlas")], "at")
  expect(ranked.map((o) => o.id)).toEqual(["atlas", "nova"])
})

test("a menu lists at most eight options", () => {
  const many = Array.from({ length: 12 }, (_, i) => option(`a${i}`, `A${i}`))
  expect(rank(many, "a")).toHaveLength(8)
})

test("handles drop accents and join words", () => {
  expect(handleOf("Atlas")).toBe("atlas")
  expect(handleOf("Revisão de Código!")).toBe("revisao-de-codigo")
})

test("mentions skip code and e-mails", () => {
  expect(mentions("@atlas look `@nova` and gus@mail.com, ```@x``` @Órion")).toEqual(["atlas", "Órion"])
})

test("named agents and teams join once", () => {
  const agents = [
    { id: "a1", name: "Atlas" },
    { id: "n1", name: "Nova" },
    { id: "r1", name: "Rosa" }
  ]
  const teams = [{ name: "Reviewers", agentIds: ["n1", "r1", "gone"] }]
  expect(toJoin("@nova and @reviewers, @atlas", ["a1"], agents, teams)).toEqual(["n1", "r1"])
})

const agent = (id: string, over: Partial<MentionAgent> = {}): MentionAgent => ({ id, name: id, model: "claude-cli/sonnet", projectId: null, ...over })

test("zorel, archived agents and other projects' agents are not callable", () => {
  const all = [agent("ana"), agent("zorel", { builtin: "zorel" }), agent("old", { archivedAt: 1 }), agent("p1", { projectId: "p" }), agent("p2", { projectId: "q" })]
  expect(callable(all, "p").map((a) => a.id)).toEqual(["ana", "p1"])
})

test("joining adds the named agents after the members and a chat holds eight", () => {
  const agents = ["ana", "bia", "cris"].map((id) => agent(id))
  expect(joining("oi @bia", ["ana"], null, agents, [])).toEqual(["ana", "bia"])
  expect(joining("oi @ana", ["ana"], null, agents, [])).toBeUndefined()
  const eight = Array.from({ length: 8 }, (_, i) => `m${i}`)
  expect(joining("oi @bia", eight, null, agents, [])).toBeUndefined()
})

test("send now joins the reply only for engines that take it and with no files", () => {
  expect(joinsTurn("claude-cli/opus", 0)).toBe(true)
  expect(joinsTurn("codex-cli/default", 0)).toBe(true)
  expect(joinsTurn("claude-cli/opus", 1)).toBe(false)
  expect(joinsTurn("ollama/llama", 0)).toBe(false)
})

test("a picture is known by its extension, whatever the case", () => {
  expect(isPicture("SCAN.TIFF")).toBe(true)
  expect(isPicture("notes")).toBe(false)
  expect(isPicture("plan.pdf")).toBe(false)
})

test("files over 20 MB are refused by name, the same file twice is one, and the box holds ten", () => {
  const one = { name: "a.png", size: 5 }
  expect(admit([one], [one, { name: "b.png", size: 1 }])).toEqual({ accepted: [1] })
  expect(admit([], [{ name: "huge.zip", size: MAX_FILE_BYTES + 1 }, one])).toEqual({ accepted: [1], tooBig: "huge.zip" })
  const held = Array.from({ length: MAX_FILES }, (_, i) => ({ name: `f${i}`, size: 1 }))
  expect(admit(held, [one]).accepted).toEqual([])
})

// ---- drafts and the queue ----

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
}

test("a draft is kept per chat and a blank one is dropped", () => {
  const s = memory()
  writeDraft("c1", "revise o plano", s)
  writeDraft("c2", "outro", s)
  expect(readDraft("c1", s)).toBe("revise o plano")
  expect(readDraft("c2", s)).toBe("outro")
  writeDraft("c1", "   ", s)
  expect(readDraft("c1", s)).toBe("")
})

test("a queue is saved as texts, restored without files and dropped when empty", () => {
  const s = memory()
  writeQueue("c1", [{ text: "um", files: [] }, { text: "dois", files: [new File(["x"], "p.png")] }], s)
  expect(readQueue("c1", s).map((d) => d.text)).toEqual(["um", "dois"])
  writeQueue("c1", [], s)
  expect(readQueue("c1", s)).toEqual([])
})

test("storage that fails or holds junk leaves the box working", () => {
  const broken = {
    getItem: () => {
      throw new Error("blocked")
    },
    setItem: () => {
      throw new Error("full")
    },
    removeItem: () => {}
  }
  expect(readDraft("c1", broken)).toBe("")
  expect(() => writeDraft("c1", "x", broken)).not.toThrow()
  expect(readQueue("c1", broken)).toEqual([])
  const junk = memory()
  junk.setItem("zorel.queue.c1", "{not json")
  expect(readQueue("c1", junk)).toEqual([])
})

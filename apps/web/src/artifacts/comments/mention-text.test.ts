import { expect, test } from "vitest"
import { segments } from "./mention-body"
import { filterTargets, insertMention, mentionQuery, toBody, toDisplay } from "./mention-text"
import { mentionTargets } from "./mention-targets"

const find = (kind: string, id: string) => ({ name: ({ p1: "Ana", p2: "Ana Maria", a1: "Rita" } as Record<string, string>)[id] ?? id })

test("a stored body reads with names and goes back to tokens only for picked mentions", () => {
  const { text, picked } = toDisplay("Hi @[person:p1] and @[agent:a1]", find)
  expect(text).toBe("Hi @Ana and @Rita")
  expect(toBody(text, picked)).toBe("Hi @[person:p1] and @[agent:a1]")
  expect(toBody("Hi @Ana typed by hand", [])).toBe("Hi @Ana typed by hand")
})

test("a longer name wins over a shorter one and a name inside a longer word is left alone", () => {
  const picked = [{ kind: "person" as const, id: "p1", name: "Ana" }, { kind: "person" as const, id: "p2", name: "Ana Maria" }]
  expect(toBody("@Ana Maria and @Ana", picked)).toBe("@[person:p2] and @[person:p1]")
  expect(toBody("@Anabel", picked)).toBe("@Anabel")
})

test("the @ query is the word at the caret that starts the text or follows a space", () => {
  expect(mentionQuery("hi @an", 6)).toEqual({ start: 3, query: "an" })
  expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" })
  expect(mentionQuery("mail me@x", 9)).toBeNull()
  expect(mentionQuery("hi @an there", 12)).toBeNull()
})

test("filter ignores case and accents and puts the names that start with the query first", () => {
  const targets = [{ id: "1", name: "Maria", color: null, kind: "person" as const }, { id: "2", name: "José", color: null, kind: "person" as const }, { id: "3", name: "Ana Maria", color: null, kind: "agent" as const }]
  expect(filterTargets(targets, "mar").map((t) => t.name)).toEqual(["Maria", "Ana Maria"])
  expect(filterTargets(targets, "jose").map((t) => t.name)).toEqual(["José"])
  expect(insertMention("hi @ma", 3, 6, { name: "Maria" })).toEqual({ text: "hi @Maria ", caret: 10 })
})

test("segments split a body into text and mentions", () => {
  expect(segments("a @[person:p1] b")).toEqual([{ text: "a " }, { mention: { kind: "person", id: "p1" } }, { text: " b" }])
})

test("only people and agents that can open the artifact are offered", () => {
  const people = [{ id: "p1", name: "Ana", color: null }, { id: "p2", name: "Bia", color: null }]
  const agents = [{ id: "a1", name: "Rita", color: null }, { id: "a2", name: "Leo", color: null }]
  const owner = { ownerType: "person" as const, ownerId: "p1" }
  const names = (share: Parameters<typeof mentionTargets>[1]) => mentionTargets(owner, share, people, agents).map((t) => t.name)
  expect(names({ workspace: "none", agents: "none", rows: [{ subject: "agent", id: "a2", level: "comment" }] })).toEqual(["Ana", "Leo"])
  expect(names({ workspace: "view", agents: "none", rows: [] })).toEqual(["Ana", "Bia"])
  expect(names({ workspace: "none", agents: "edit", rows: [] })).toEqual(["Ana", "Rita", "Leo"])
})

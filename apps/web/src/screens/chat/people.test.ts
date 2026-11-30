import { expect, test } from "vitest"
import { foreignAuthor, initials, personName } from "./people"

const people = [{ id: "u1", name: "Ana Souza" }, { id: "u2", name: "Rui" }]
const shared = { visibility: "shared" } as const
const priv = { visibility: "private" } as const

test("another person's message in a shared channel is theirs, with their name", () => {
  expect(foreignAuthor({ authorPersonId: "u1" }, shared, "u2", people)).toBe("Ana Souza")
})

test("my own message, a private chat and an authorless message are never foreign", () => {
  expect(foreignAuthor({ authorPersonId: "u2" }, shared, "u2", people)).toBeUndefined()
  expect(foreignAuthor({ authorPersonId: "u1" }, priv, "u2", people)).toBeUndefined()
  expect(foreignAuthor({}, shared, "u2", people)).toBeUndefined()
  expect(foreignAuthor({ authorPersonId: null }, shared, "u2", people)).toBeUndefined()
  expect(foreignAuthor({ authorPersonId: "u1" }, undefined, "u2", people)).toBeUndefined()
})

test("a person the team list does not know reads as their id", () => {
  expect(foreignAuthor({ authorPersonId: "u9" }, shared, "u2", people)).toBe("u9")
  expect(personName(people, "u2")).toBe("Rui")
})

test("initials are the first letters of the first and last words, or the first two of one word", () => {
  expect(initials("Ana Souza")).toBe("AS")
  expect(initials("Rui")).toBe("RU")
  expect(initials("Ana Maria Souza")).toBe("AS")
  expect(initials("")).toBe("")
})

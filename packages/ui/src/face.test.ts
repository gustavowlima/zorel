import { expect, test } from "bun:test"
import { EYES, eyesOf } from "./face"

test("a name always gets the same eyes, whatever its case and accents, and names spread over the five shapes", () => {
  expect(eyesOf("Téo")).toBe(eyesOf(" teo "))
  const names = ["Rafa", "Bia", "Lia", "Téo", "Luna", "Rita", "Beto", "Caio", "Nina", "Vera", "Atlas", "Zorel", "Duda", "Iris", "Nilo", "Olga"]
  expect(new Set(names.map(eyesOf)).size).toBe(Object.keys(EYES).length)
})

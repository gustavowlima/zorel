import { expect, test } from "bun:test"
import { geometry, ringsOf } from "./agent-rings.ts"

test("the same name always draws the same rings", () => {
  expect(ringsOf("Atlas")).toEqual(ringsOf("Atlas"))
  expect(ringsOf("Ação")).toEqual(ringsOf("acao"))
})

test("every ring keeps at least two edges and never closes completely", () => {
  for (const name of ["", "a", "Atlas", "Pesquisador", "Maria Luiza", "Agente 47", "日本語", "🙂", "zzzz", "aaaa"]) {
    const rings = ringsOf(name)
    expect(rings).toHaveLength(3)
    for (const { edges } of rings) {
      const open = edges.filter(Boolean).length
      expect(open).toBeGreaterThanOrEqual(2)
      expect(open).toBeLessThan(6)
    }
  }
})

test("different names mostly draw different avatars", () => {
  const names = ["Atlas", "Pesquisador", "Redator", "Analista", "Revisor", "Zorel", "Maria Luiza", "Agente 47", "Builder", "Escritor"]
  const drawings = new Set(names.map((n) => JSON.stringify(ringsOf(n))))
  expect(drawings.size).toBeGreaterThanOrEqual(8)
})

test("small sizes draw two thicker rings", () => {
  expect(geometry(16).radii).toHaveLength(2)
  expect(geometry(16).width).toBeGreaterThan(geometry(56).width)
  expect(geometry(56).radii).toHaveLength(3)
})

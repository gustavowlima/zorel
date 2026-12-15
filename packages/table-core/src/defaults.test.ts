import { expect, test } from "bun:test"
import { starterTable } from "./defaults.ts"

test("a starter table speaks the person's language and keeps the same shape", () => {
  const en = starterTable(undefined, "en")
  const pt = starterTable(undefined, "pt-BR")
  expect(en.fields.map((f) => f.name)).toEqual(["Title", "Status", "Date"])
  expect(en.views[0]!.name).toBe("Table")
  expect(pt.fields.map((f) => f.name)).toEqual(["Título", "Situação", "Data"])
  expect(pt.views[0]!.name).toBe("Tabela")
  expect(pt.fields[1]!.options?.map((o) => o.label)).toEqual(["A fazer", "Em andamento", "Concluído"])
  expect(pt.fields.map((f) => f.type)).toEqual(en.fields.map((f) => f.type))
})

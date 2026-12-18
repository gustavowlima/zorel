import { expect, test } from "vitest"
import { shownOf } from "./shown-title"

test("a document with its made-with name shows its first heading; boards and typed names keep theirs", () => {
  expect(shownOf({ title: "Documento", kind: "document", excerpt: "# Reunião de terça\n\ntexto" })).toBe("Reunião de terça")
  expect(shownOf({ title: "Documento", kind: "document", excerpt: "" })).toBe("Documento")
  expect(shownOf({ title: "Minha nota", kind: "document", excerpt: "# Outra" })).toBe("Minha nota")
  expect(shownOf({ title: "Quadro", kind: "board", excerpt: "<svg/>" })).toBe("Quadro")
})

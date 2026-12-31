import { excerpt, isFrom, readQuote, withQuote } from "@zorel/client"
import { expect, test } from "vitest"
import { mentions } from "../../../shell/crew"

test("a quote goes out as Markdown and comes back in its two parts", () => {
  for (const who of ["Rafa", undefined]) {
    const quote = { who, text: "O frete é R$ 14" }
    expect(readQuote(withQuote(quote, "E no Norte?\n\nE no Sul?"))).toEqual({ quote, text: "E no Norte?\n\nE no Sul?" })
  }
  expect(readQuote("sem citação")).toEqual({ text: "sem citação" })
  expect(readQuote("> a\n> b\n\nescrita à mão")).toEqual({ text: "> a\n> b\n\nescrita à mão" })
})

test("the excerpt is one plain line that calls nobody, without the quote its message answered", () => {
  const line = excerpt("> **Ana:** antes\n\n## Plano\n\n- peça ao @leo\n- use $deploy em `src/a.ts`, veja [isto](https://x.dev) e a@b.com por R$ 2\n```ts\nx\n```")
  expect(line).toBe("Plano peça ao leo use deploy em src/a.ts, veja isto e a@b.com por R$ 2")
  expect(mentions(line)).toEqual([])
  expect(excerpt("```ts\nconst a = 1\n```")).toBe("const a = 1")
  expect([...excerpt("é".repeat(500))]).toHaveLength(201)
})

test("a quote of one bubble finds the reply it came from", () => {
  const reply = `Vou ver.\n\nO frete é **R$ 14**. ${"x".repeat(300)}`
  const quote = { who: "Rafa", text: excerpt(reply.slice(10)) }
  expect(isFrom(quote, reply)).toBe(true)
  expect(isFrom(quote, "Outra coisa")).toBe(false)
})

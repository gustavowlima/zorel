import { setLocale } from "@zorel/i18n"
import { afterEach, expect, it } from "vitest"
import { readableArgs, stepName } from "./step-names"

afterEach(() => setLocale("en"))

it("a tool's id is said in words, with what it was about", () => {
  expect(stepName({ tool: "browser_navigate", args: '{"url":"https://a.dev/x"}' })).toEqual({ words: "Open a page", about: "https://a.dev/x" })
  setLocale("pt-BR")
  expect(stepName({ tool: "browser_navigate", args: '{"url":"https://a.dev/x"}' }).words).toBe("Abriu uma página")
  expect(stepName({ tool: "zorel_remember", title: "Remember: likes tea" })).toEqual({ words: "Guardou na memória", about: "likes tea" })
})

it("the engine's own titles are translated; a sentence the agent wrote is not", () => {
  setLocale("pt-BR")
  expect(stepName({ tool: "read", title: "Read frete.ts", detail: "src/frete.ts" })).toEqual({ words: "Leu frete.ts", about: "src/frete.ts" })
  expect(stepName({ tool: "run", title: "Run a command", detail: "git  status" })).toEqual({ words: "Executou um comando", about: "git status" })
  expect(stepName({ tool: "run", title: "Read the order", detail: "cat a.ts" }).words).toBe("Read the order")
  expect(stepName({ tool: "run", args: "bun test" })).toEqual({ words: "Executou um comando", about: "bun test" })
  expect(stepName({ tool: "edit", args: "src/a.ts" }).words).toBe("Editou src/a.ts")
  expect(stepName({ tool: "zorel_artifact_read", args: '{"id":"a78a2515-44e5-4945-9c63-db9f4df49684"}' })).toEqual({ words: "Leu um artefato", about: "" })
  expect(stepName({ tool: "github_list_issues" })).toEqual({ words: "github list issues", about: "" })
})

it("arguments are lines, not JSON; cut JSON stays as it came", () => {
  expect(readableArgs('{"url":"https://a.dev"}')).toBe("https://a.dev")
  expect(readableArgs('{"ref":"e1","n":2}')).toBe("ref: e1\nn: 2")
  expect(readableArgs('{"ref":"e1"')).toBe('{"ref":"e1"')
  expect(readableArgs("bun test")).toBe("bun test")
})

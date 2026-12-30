import { afterEach, expect, test } from "vitest"
import { locale, setLocale, t, type MessageKey } from "@zorel/i18n"
import { DEFAULT_TRUST, GENERAL, STEPS, SUGGESTIONS, TEMPLATES, builderModel, canAdvance, engineState, freeName, hasAnyAi, nextStep, prevStep, templateFor } from "./rules"
import type { Scan } from "./use-scan"

afterEach(() => setLocale("en"))

test("words pick the first matching template in either language", () => {
  const name = (text: string) => templateFor(text)?.name
  expect(name("responder meus clientes mais rápido")).toBe("Duda")
  expect(name("Answer my customers")).toBe("Duda")
  expect(name("organizar a SEMANA")).toBe("Lia")
  expect(name("Pesquisar notícias")).toBe("Iris")
  expect(name("escrever e-mails")).toBe("Nina")
  expect(name("cuidar das finanças")).toBe("Téo")
  expect(name("consertar um bug no código")).toBe("Leo")
  expect(name("fix the app")).toBe("Leo")
})

test("a keyword must start a word", () => {
  // "app" inside "whatsapp" is not the coder: the words are free text, so the general assistant.
  expect(templateFor("meu whatsapp")?.name).toBe("Bia")
})

test("free text makes the general assistant and too little makes none", () => {
  expect(templateFor("cuidar do jardim")).toBe(GENERAL)
  expect(templateFor("  oi ")).toBeNull()
  expect(templateFor("")).toBeNull()
})

test("every suggestion picks its own template in both languages", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    setLocale(lang)
    for (const key of SUGGESTIONS) {
      const label = t(`firstRun.suggestions.${key}`)
      expect(templateFor(label)?.key, `${lang}: ${label}`).toBe(key)
    }
  }
})

test("every template has its texts in both languages and English instructions", () => {
  for (const template of [...TEMPLATES, GENERAL]) {
    for (const lang of ["en", "pt-BR"] as const) {
      setLocale(lang)
      const key = `firstRun.agents.${template.key}.role` as MessageKey
      expect(t(key), `${lang} lacks ${key}`).not.toBe(key)
    }
    expect(/^[\x20-\x7e]+$/.test(template.instructions), `${template.name} is told in English`).toBe(true)
  }
  expect(locale()).toBe("pt-BR")
})

test("a suggested name steps aside for one already taken", () => {
  expect(freeName("Duda", ["Alice"])).toBe("Duda")
  expect(freeName("Téo", ["teo", "Téo 2"])).toBe("Téo 3")
})

test("four steps, one after the other; an agent works in its project's folder unless told otherwise", () => {
  expect(STEPS).toEqual(["hello", "ask", "meet", "trust", "scan"])
  expect(prevStep("hello")).toBeNull()
  expect(nextStep("hello")).toBe("ask")
  expect(nextStep("scan")).toBeNull()
  expect(DEFAULT_TRUST).toBe("workspace")
})

test("the AIs' step waits only for the look at this computer, and the last for words that make an agent", () => {
  expect(canAdvance("hello", { scanned: false, template: null })).toBe(true)
  expect(canAdvance("scan", { scanned: false, template: null })).toBe(false)
  expect(canAdvance("scan", { scanned: true, template: null })).toBe(true)
  expect(canAdvance("ask", { scanned: true, template: null })).toBe(false)
  expect(canAdvance("ask", { scanned: false, template: GENERAL })).toBe(true)
})

test("where each AI stands on this computer", () => {
  const account = (over: object) => ({ provider: "claude", installed: true, loggedIn: false, loggingIn: false, ...over })
  const scan = (over: object) => ({ accounts: [], models: [], cli: [], ...over }) as unknown as Scan
  const claude = (over: object) => engineState("claude", scan({ accounts: [account(over)] }))
  expect(engineState("claude", null)).toBe("reading")
  expect(engineState("claude", scan({}))).toBe("missing")
  expect(claude({ installed: false })).toBe("missing")
  expect(claude({})).toBe("signedOut")
  expect(claude({ loggingIn: true })).toBe("signingIn")
  expect(claude({ loggedIn: true })).toBe("ready")
  expect(engineState("antigravity", scan({ cli: null }))).toBe("reading")
  expect(engineState("antigravity", scan({ cli: [{ id: "antigravity", version: null }] }))).toBe("missing")
  expect(engineState("antigravity", scan({ cli: [{ id: "antigravity", version: "1.0" }] }))).toBe("terminal")
  expect(engineState("antigravity", scan({ models: [{ provider: "antigravity", available: true }] }))).toBe("ready")
  expect(engineState("local", scan({ models: [{ provider: "ollama", available: false }] }))).toBe("missing")
  expect(engineState("local", scan({ models: [{ provider: "lmstudio", available: true }] }))).toBe("ready")
  expect(hasAnyAi(null)).toBe(false)
  expect(hasAnyAi(scan({ accounts: [account({})] }))).toBe(false)
  // An API key lights none of the four, and still answers.
  expect(hasAnyAi(scan({ models: [{ provider: "openrouter", available: true }] }))).toBe(true)
})

test("the first agent runs on Sonnet, then a Codex model, then a subscription, then any model that is ready", () => {
  const model = (id: string, available: boolean, kind = "api") => ({ id, available, kind })
  expect(builderModel([model("codex-cli/default", true, "subscription"), model("claude-cli/sonnet", true, "subscription")])).toBe("claude-cli/sonnet")
  expect(builderModel([model("claude-cli/sonnet", false, "subscription"), model("codex-cli/default", true, "subscription")])).toBe("codex-cli/default")
  expect(builderModel([model("openai/gpt", true), model("gemini/x", true, "subscription")])).toBe("gemini/x")
  expect(builderModel([model("openai/gpt", true), model("pending…", true, "subscription")])).toBe("openai/gpt")
  expect(builderModel([model("openai/gpt", false)])).toBeNull()
})

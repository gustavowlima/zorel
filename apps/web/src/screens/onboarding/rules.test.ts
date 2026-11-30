import { afterEach, expect, test } from "vitest"
import { locale, setLocale, t, type MessageKey } from "@zorel/i18n"
import { GENERAL, RULES, STEPS, SUGGESTIONS, TEMPLATES, TRUSTS, DEFAULT_TRUST, builderModel, canAdvance, consequences, enterHint, folderName, footnote, nextStep, prevStep, primary, secondary, takesKeys, templateFor, tilde, trustAfterKey } from "./rules"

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
      for (const part of ["role", "does1", "does2", "does3"]) {
        const key = `firstRun.agents.${template.key}.${part}` as MessageKey
        expect(t(key), `${lang} lacks ${key}`).not.toBe(key)
      }
    }
    expect(/^[\x20-\x7e]+$/.test(template.instructions), `${template.name} is told in English`).toBe(true)
  }
  expect(locale()).toBe("pt-BR")
})

test("the levels say what the engine policy does", () => {
  const allowed = (level: (typeof TRUSTS)[number]) => consequences(level).filter(([, ok]) => ok).map(([rule]) => rule)
  expect(allowed("ask")).toEqual(["readFolder"])
  expect(allowed("workspace")).toEqual(["readFolder", "editFolder", "runCommands"])
  expect(allowed("full").length).toBe(RULES.length)
  expect(DEFAULT_TRUST).toBe("workspace")
  expect(TRUSTS).toEqual(["ask", "workspace", "full"])
})

test("the arrows move the trust level within the ends", () => {
  expect(trustAfterKey("workspace", "ArrowLeft")).toBe("ask")
  expect(trustAfterKey("ask", "ArrowLeft")).toBe("ask")
  expect(trustAfterKey("workspace", "ArrowRight")).toBe("full")
  expect(trustAfterKey("full", "ArrowRight")).toBe("full")
  expect(trustAfterKey("full", "a")).toBe("full")
})

test("the steps go one after the other, Back from the second, and the last has no next", () => {
  expect(STEPS).toEqual(["hello", "scan", "ask", "trust", "perms", "suggest"])
  expect(prevStep("hello")).toBeNull()
  expect(prevStep("scan")).toBe("hello")
  expect(nextStep("perms")).toBe("suggest")
  expect(nextStep("suggest")).toBeNull()
})

test("Enter and the footer do what each step offers", () => {
  expect(primary("hello")).toEqual({ label: "firstRun.continue", move: { kind: "advance" } })
  expect(primary("suggest").move).toEqual({ kind: "suggest", enabled: true })
  expect(secondary("perms")?.move).toEqual({ kind: "later" })
  expect(secondary("suggest")?.move).toEqual({ kind: "suggest", enabled: false })
  expect(secondary("trust")).toBeNull()
  expect(enterHint("hello")).toBe(true)
  expect(enterHint("scan")).toBe(false)
  expect(footnote("suggest")).toBe("suggest.later")
  expect(STEPS.filter(takesKeys)).toEqual(["scan", "trust", "perms", "suggest"])
})

test("Scan waits for an AI and Ask for words that make an agent", () => {
  expect(canAdvance("scan", { aiReady: false, template: null })).toBe(false)
  expect(canAdvance("scan", { aiReady: true, template: null })).toBe(true)
  expect(canAdvance("ask", { aiReady: true, template: null })).toBe(false)
  expect(canAdvance("ask", { aiReady: false, template: GENERAL })).toBe(true)
  expect(canAdvance("hello", { aiReady: false, template: null })).toBe(true)
})

test("the first agent runs on Sonnet, then a Codex model, then a subscription, then any model that is ready", () => {
  const model = (id: string, available: boolean, kind = "api") => ({ id, available, kind })
  expect(builderModel([model("codex-cli/default", true, "subscription"), model("claude-cli/sonnet", true, "subscription")])).toBe("claude-cli/sonnet")
  expect(builderModel([model("claude-cli/sonnet", false, "subscription"), model("codex-cli/default", true, "subscription")])).toBe("codex-cli/default")
  expect(builderModel([model("openai/gpt", true), model("gemini/x", true, "subscription")])).toBe("gemini/x")
  expect(builderModel([model("openai/gpt", true), model("pending…", true, "subscription")])).toBe("openai/gpt")
  expect(builderModel([model("openai/gpt", false)])).toBeNull()
})

test("a folder shows from the home folder and names its project", () => {
  expect(tilde("/Users/me/Projetos", "/Users/me")).toBe("~/Projetos")
  expect(tilde("/Users/me", "/Users/me")).toBe("~")
  expect(tilde("/Users/meow/x", "/Users/me")).toBe("/Users/meow/x")
  expect(tilde("/work/loja", undefined)).toBe("/work/loja")
  expect(folderName("/work/loja")).toBe("loja")
  expect(folderName("C:\\work\\loja\\")).toBe("loja")
})

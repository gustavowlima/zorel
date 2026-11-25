// Retired terms in every namespace, with the exemption per (key, term): the review's regressions must show.
import { describe, expect, test } from "bun:test"
import { compareTerms, KEPT, term, terms } from "./i18n-terms.ts"

const base = { nav: { skills: "Skills" }, chat: { editFromHere: "Editar a partir daqui" } }

describe("retired terms", () => {
  test("a term outside Home's namespaces shows (\"Ver o diff do turno\" in chat)", () => {
    const now = { ...base, chat: { editFromHere: "Ver o diff do turno" } }
    expect(compareTerms(terms(base), terms(now)).added).toEqual(["chat.editFromHere · diff", "chat.editFromHere · turno"])
  })

  test("an exempt key gains nothing: nav.skills may say skill, not workspace", () => {
    const now = { ...base, nav: { skills: "Skills do workspace" } }
    const { added, removed } = compareTerms(terms(base), terms(now))
    expect(added).toEqual(["nav.skills · workspace"])
    expect(removed).toEqual([])
  })

  test("a paid term is reported, so --update can lock it", () => {
    const now = { ...base, nav: { skills: "Habilidades" } }
    expect(compareTerms(terms(base), terms(now))).toEqual({ added: [], removed: ["nav.skills · skill"] })
  })

  test("Notificações only under a key about notifications", () => {
    const t = terms({ settings: { notifications: "Notificações" }, home: { seeAll: "Ver as Notificações" } })
    expect(t).toEqual({ "home.seeAll": ["notificações"] })
  })

  test("one spelling per term", () => {
    expect(["Skills", "skill", "Tokens", "turnos", "Builder", "Notificação"].map(term)).toEqual([
      "skill",
      "skill",
      "token",
      "turno",
      "builder",
      "notificações"
    ])
  })
})

describe("the glossary's exceptions", () => {
  test("a placeholder isn't text anyone reads", () => {
    expect(terms({ agent: { skillsTab: { action: "{action}: {skill}" } }, x: { y: "%{skill} pronto" } })).toEqual({})
  })
  test("a term stays only where KEPT names the key, and only that term", () => {
    const t = terms({
      git: { message: "Mensagem do commit", pr: "Abrir pull request" },
      providers: { names: { gemini: "Gemini CLI" } },
      usage: { tokens: "Tokens", empty: "Nenhum turno ainda" },
      channels: { paste: "Cole a chave do bot (o BotFather chama de token)", token: "Token do bot" },
      skills: { nativeHint: "As habilidades (~/.claude/skills) e o workspace" }
    })
    expect(t).toEqual({ "channels.token": ["token"], "skills.nativeHint": ["workspace"], "usage.empty": ["turno"] })
  })
  test("every exception says why", () => {
    for (const k of KEPT) expect(k.why.length).toBeGreaterThan(10)
  })
})

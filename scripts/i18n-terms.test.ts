// Retired terms in every namespace, with the exemption per (key, term): the review's regressions must show.
import { describe, expect, test } from "bun:test"
import { compareTerms, term, terms } from "./i18n-terms.ts"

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

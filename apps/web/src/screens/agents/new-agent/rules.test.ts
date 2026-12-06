import { AGENT_TEMPLATES, TEMPLATE_CATEGORIES } from "@zorel/client"
import { setLocale, t, type MessageKey } from "@zorel/i18n"
import { describe, expect, test } from "vitest"
import { templateViews } from "./browse.tsx"
import { blankFields, canCreate, createPayload, emptySources, groupsOf, lockedOf, mergeDraft, splitMatch, type Fields } from "./rules.ts"

const reply: Fields = { name: "Lupa", title: "Code reviewer", description: "Reads PRs.", instructions: "Review.", model: "claude-cli/sonnet", effort: "high", access: "ask", web: false, browser: true }

describe("mergeDraft: a field the person edited is never overwritten", () => {
  test("fills empty and draft fields, keeps mine ones", () => {
    const fields = { ...blankFields("m/x"), name: "Ana", title: "old draft" }
    const sources = { ...emptySources(), name: "mine" as const, title: "draft" as const }
    const out = mergeDraft(fields, sources, reply)
    expect(out.fields.name).toBe("Ana")
    expect(out.sources.name).toBe("mine")
    expect(out.fields.title).toBe("Code reviewer")
    expect(out.sources.title).toBe("draft")
    expect(out.fields.access).toBe("ask")
  })
  test("an emptied field stays the person's", () => {
    const out = mergeDraft({ ...blankFields("m/x"), description: "" }, { ...emptySources(), description: "mine" }, reply)
    expect(out.fields.description).toBe("")
  })
  test("the redo request carries the person's fields as locked", () => {
    const fields = { ...blankFields("m/x"), name: " Ana ", title: "Lead", access: "ask" as const }
    expect(lockedOf(fields, { ...emptySources(), name: "mine", title: "draft", access: "mine" })).toEqual({ name: "Ana", access: "ask" })
    expect(lockedOf(fields, emptySources())).toBeUndefined()
  })
})

describe("create", () => {
  test("needs a name and instructions or a description, and no draft running", () => {
    expect(canCreate({ ...blankFields("m"), name: "Ana" }, false)).toBe(false)
    expect(canCreate({ ...blankFields("m"), name: "Ana", description: "Does it" }, false)).toBe(true)
    expect(canCreate({ ...blankFields("m"), name: "Ana", description: "Does it" }, true)).toBe(false)
  })
  test("the payload trims, falls back to the description and never offers full access", () => {
    const body = createPayload({ ...reply, name: " Lupa ", instructions: " " }, { knowledge: "write" })
    expect(body).toMatchObject({ name: "Lupa", instructions: "Reads PRs.", access: "ask", knowledge: "write", permissions: { web: false, browser: true, grants: {}, always: [] } })
  })
})

describe("browse", () => {
  setLocale("pt-BR")
  const views = templateViews()
  test("All groups by category in the catalog's order; a chip or a query is one flat group", () => {
    const groups = groupsOf(views, TEMPLATE_CATEGORIES, "all", "")
    expect(groups.map((g) => g.category)).toEqual([...TEMPLATE_CATEGORIES])
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(AGENT_TEMPLATES.length)
    const chip = groupsOf(views, TEMPLATE_CATEGORIES, "customers", "")
    expect(chip).toHaveLength(1)
    expect(chip[0]?.category).toBeNull()
    expect(chip[0]?.items.every((v) => v.tpl.category === "customers")).toBe(true)
  })
  test("search reads role, name, line and tags, without accents", () => {
    expect(groupsOf(views, TEMPLATE_CATEGORIES, "all", "revisor")[0]?.items.map((v) => v.tpl.id)).toContain("code-reviewer")
    expect(groupsOf(views, TEMPLATE_CATEGORIES, "all", "github")[0]?.items.map((v) => v.tpl.id)).toContain("developer")
    expect(groupsOf(views, TEMPLATE_CATEGORIES, "all", "operacoes financeiro xyz")[0]?.items).toEqual([])
    expect(splitMatch("Revisor de código", "codigo")).toEqual(["Revisor de ", "código", ""])
  })
  test("a role is never just its category's name, in both languages", () => {
    for (const locale of ["en", "pt-BR"] as const) {
      setLocale(locale)
      for (const tpl of AGENT_TEMPLATES) expect(t(tpl.role as MessageKey)).not.toBe(t(`templates.cat.${tpl.category}`))
    }
    setLocale("pt-BR")
  })
})

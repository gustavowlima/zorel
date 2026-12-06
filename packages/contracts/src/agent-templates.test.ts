// Spec 042: every template is a valid new agent, with a specific role (never its category's name) in both languages.
import { expect, test } from "bun:test"
import { Schema } from "effect"
import { readFileSync } from "node:fs"
import { en } from "../../i18n/src/en.ts"
import { ptBR } from "../../i18n/src/pt-BR.ts"
import { AGENT_TEMPLATES, TEMPLATE_CATEGORIES } from "./agent-templates.ts"
import { NewAgent } from "./inputs.ts"

const at = (catalog: unknown, key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], catalog) as string | undefined

test("templates: unique ids, every category used, each one passes the real NewAgent schema", () => {
  expect(new Set(AGENT_TEMPLATES.map((t) => t.id)).size).toBe(AGENT_TEMPLATES.length)
  expect(new Set(AGENT_TEMPLATES.map((t) => t.name)).size).toBe(AGENT_TEMPLATES.length)
  expect(new Set(AGENT_TEMPLATES.map((t) => t.category))).toEqual(new Set(TEMPLATE_CATEGORIES))
  for (const t of AGENT_TEMPLATES) {
    const payload = {
      name: t.name,
      title: at(en, t.role),
      description: at(en, t.line),
      instructions: t.instructions,
      model: "claude-cli/sonnet",
      access: t.access,
      permissions: { web: t.web, browser: t.browser, grants: {}, always: [] },
      memory: t.memory,
      knowledge: t.knowledge
    }
    expect(() => Schema.decodeUnknownSync(NewAgent)(payload)).not.toThrow()
    expect(t.instructions).not.toMatch(/reply in|answer in (english|portuguese)/i) // never forces a reply language
  }
})

test("templates: a role in each language, specific (never a category's label)", () => {
  for (const catalog of [en, ptBR]) {
    const labels = TEMPLATE_CATEGORIES.map((c) => at(catalog, `templates.cat.${c}`)?.toLowerCase())
    expect(labels.every(Boolean)).toBe(true)
    for (const t of AGENT_TEMPLATES) {
      const role = at(catalog, t.role)
      expect(role, t.role).toBeTruthy()
      expect(at(catalog, t.line), t.line).toBeTruthy()
      expect(labels).not.toContain(role!.toLowerCase())
      expect(labels.some((l) => l!.startsWith(role!.toLowerCase()))).toBe(false) // nor its first word ("Operações")
    }
    expect(new Set(AGENT_TEMPLATES.map((t) => at(catalog, t.role))).size).toBe(AGENT_TEMPLATES.length)
  }
})

test("templates: suggested connectors exist in the web's connector catalog", () => {
  const catalog = readFileSync(new URL("../../../apps/web/src/screens/settings/sections-b/rules/connectors.ts", import.meta.url), "utf8")
  for (const id of AGENT_TEMPLATES.flatMap((t) => t.connectors)) expect(catalog, id).toContain(`"${id}"`)
})

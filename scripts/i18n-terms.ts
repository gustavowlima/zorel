// Retired and technical terms in the pt-BR interface text (check:i18n runs it; i18n-terms.test.ts proves it). Every
// namespace is read. What exists today is frozen in packages/i18n/retired-terms.json as (key, term) pairs: a key that
// already says "skill" may keep it, but gains nothing else, and no other key may start using a term. "Notificações"
// names the system notices only, so a key about notifications may use it.

const JARGON = /\b(?:tokens?|diff|MCP|skills?|CLI|turnos?|workspace|prompt|commit|pull request|webhook|sandbox|Builder)\b/gi
const NOTICES = /\bNotifica(?:ções|ção)\b/gi

/** One spelling per term: lower case, singular ("Skills" → "skill", "turnos" → "turno"). */
export function term(word: string): string {
  const w = word.toLowerCase()
  if (w.startsWith("notifica")) return "notificações"
  return /^(?:tokens|skills|turnos)$/.test(w) ? w.slice(0, -1) : w
}

/** key → the terms its text uses (sorted). */
export type Terms = Record<string, string[]>

export function terms(catalog: Record<string, unknown>): Terms {
  const out: Terms = {}
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") {
      const found = new Set([...node.matchAll(JARGON)].map((m) => term(m[0])))
      if (!/notif/i.test(path)) for (const m of node.matchAll(NOTICES)) found.add(term(m[0]))
      if (found.size) out[path] = [...found].sort()
    } else if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k)
    }
  }
  walk(catalog, "")
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
}

/** Pairs added (fail: a new technical term) and removed (paid: fail until --update locks the baseline). */
export function compareTerms(base: Terms, now: Terms): { added: string[]; removed: string[] } {
  const pairs = (t: Terms) => new Set(Object.entries(t).flatMap(([k, ts]) => ts.map((x) => `${k} · ${x}`)))
  const [was, is] = [pairs(base), pairs(now)]
  return { added: [...is].filter((p) => !was.has(p)).sort(), removed: [...was].filter((p) => !is.has(p)).sort() }
}

// Retired and technical terms in the pt-BR interface text (check:i18n runs it; i18n-terms.test.ts proves it). Every
// namespace is read; placeholders ({name}, %{name}) aren't text anyone reads, so they don't count. The glossary (design
// spec fase3-linguagem-entrada §1) left the baseline in packages/i18n/retired-terms.json empty: a term may stay only
// where KEPT names the key and says why. "Notificações" names the system notices only, so a key about notifications
// may use it.

const JARGON = /\b(?:tokens?|diff|MCP|skills?|CLI|turnos?|workspace|prompt|commit|pull request|webhook|sandbox|Builder)\b/gi
const NOTICES = /\bNotifica(?:ções|ção)\b/gi

/** One spelling per term: lower case, singular ("Skills" → "skill", "turnos" → "turno"). */
export function term(word: string): string {
  const w = word.toLowerCase()
  if (w.startsWith("notifica")) return "notificações"
  return /^(?:tokens|skills|turnos)$/.test(w) ? w.slice(0, -1) : w
}

export type Terms = Record<string, string[]>

// Where a term stays on purpose (design spec §1, "Continua só em"): a key, or a namespace ending in ".", with its
// terms and the reason. Everything else says it in plain words.
export const KEPT: ReadonlyArray<{ readonly keys: ReadonlyArray<string>; readonly terms: ReadonlyArray<string>; readonly why: string }> = [
  {
    keys: ["git."],
    terms: ["commit", "pull request"],
    why: "the Git panel shows only in a project with Git, to people who know its words"
  },
  {
    keys: [
      "mobile.chat.gitHint",
      "mobile.work.ahead.",
      "mobile.work.branchBody",
      "mobile.work.commit",
      "mobile.work.commitTitle",
      "mobile.work.commitVerb",
      "mobile.work.gitDone.",
      "mobile.work.openPr",
      "mobile.work.pr",
      "mobile.work.prTitle",
      "mobile.work.pushTitle.",
      "mobile.work.switchBody",
      "mobile.work.uncommitted.",
      "mobile.work.commitFiles.",
      "mobile.work.commitNote",
      "mobile.work.commitNoteIos",
      "mobile.work.commitsCount.",
      "mobile.work.notCommitted",
      "mobile.work.prNumber",
      "mobile.work.pushCommits.",
      "worktrees.ahead.",
      "worktrees.behind."
    ],
    terms: ["commit", "pull request"],
    why: "the phone's Git sheet (Work › Git, and the menu entry that opens it) and the channel's Worktrees tab: Git's own words, shown only with Git"
  },
  {
    keys: ["providers.names.gemini", "model.providers.gemini-cli", "providers.cliInstallHints.gemini"],
    terms: ["cli"],
    why: "a product's name (Gemini CLI) and its install command"
  },
  { keys: ["skills.nativeHint"], terms: ["skill"], why: "a file path (~/.claude/skills)" },
  {
    keys: ["mobile.menu.pending", "mobile.pending.", "notifications.", "nav.notifications", "nav.needsYou"],
    terms: ["notificações"],
    why: "the place that replaced Pendências is named Notificações (spec 030, owner decision D9)"
  },
  { keys: ["workspaces."], terms: ["workspace"], why: "the feature's own name (spec 023, owner decision 1: Workspace)" },
  { keys: ["mcp.urlHint"], terms: ["mcp"], why: "inside the custom connector form (dev tools), where the address is an MCP server's" },
  {
    keys: ["channels.paste", "connectors.tokenPlaceholder", "setup.cloudflareSteps"],
    terms: ["token"],
    why: "in parentheses, the word the other site shows (BotFather, the personal access token, cloudflared --token)"
  },
  {
    keys: [
      "agent.tokens",
      "context.lastRead",
      "context.ofWindow",
      "context.tokensOnly",
      "context.windowUnknown",
      "routines.runs.tokens",
      "usage.metricTokens",
      "usage.shareOfCost",
      "usage.shareOfTokens",
      "usage.tokens",
      "usage.tokensInOut",
      "usage.totalTokens",
      "usage.unpricedTokens",
      "usage.chart.tokens"
    ],
    terms: ["token"],
    why: "the provider's unit next to a number (Usage's details, Context, a run's size)"
  }
]

const kept = (key: string, t: string) => KEPT.some((k) => k.terms.includes(t) && k.keys.some((x) => (x.endsWith(".") ? key.startsWith(x) : key === x)))

/** key → the terms its text uses (sorted), the ones KEPT on purpose left out. */
export function terms(catalog: Record<string, unknown>): Terms {
  const out: Terms = {}
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") {
      const text = node.replace(/%?\{[^}]*\}/g, " ")
      const found = new Set([...text.matchAll(JARGON)].map((m) => term(m[0])).filter((t) => !kept(path, t)))
      if (!/notif/i.test(path)) for (const m of text.matchAll(NOTICES)) if (!kept(path, term(m[0]))) found.add(term(m[0]))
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

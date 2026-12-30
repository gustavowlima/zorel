// The first run's rules (ported from zorel-model's onboarding.rs, the approved "first time in Zorel" prototype): which first
// agent the person's own words make (a keyword table, no model call), how much it may do on its own, the steps, and where
// each AI stands on this computer.
import type { Scan } from "./use-scan"

/** A first agent the first run can make. Its role is a catalog text (`firstRun.agents.<key>.role`); the instructions are model-facing, so they are English and never force a reply language. */
export interface Template {
  key: string
  name: string
  /** The agent hue it is drawn in (an index into the twelve named hues). */
  tone: number
  /** Word starts (accent- and case-folded) that pick it. */
  keywords: readonly string[]
  instructions: string
}

/** In order: the first template with a matching word wins. */
export const TEMPLATES: readonly Template[] = [
  { key: "support", name: "Duda", tone: 5, keywords: ["client", "suporte", "atend", "respond", "customer", "support", "answer", "reply", "repl"], instructions: "You look after my customers. Draft replies that are ready to send, in the voice of my business. When a reply needs a fact you don't have, ask me instead of guessing. Learn how we talk to customers from what I correct." },
  { key: "week", name: "Lia", tone: 0, keywords: ["seman", "agenda", "tarefa", "organiz", "week", "schedul", "calendar", "task"], instructions: "You organise my week. Build the week from what I tell you, keep track of what can't slip and remind me before it does. Ask when a priority or a date is unclear." },
  { key: "research", name: "Iris", tone: 1, keywords: ["pesquis", "resum", "noticia", "estud", "research", "summar", "news", "study", "read"], instructions: "You research and summarise for me. Read the sources yourself, summarise in short points with links to where each point came from, and say plainly when you found nothing reliable." },
  { key: "writing", name: "Nina", tone: 2, keywords: ["escrev", "email", "mail", "post", "texto", "redac", "write", "writing", "text", "copy"], instructions: "You write in my voice. Deliver drafts that are ready to use and adjust the tone to what I ask. Ask who a text is for when it isn't clear." },
  { key: "numbers", name: "Téo", tone: 3, keywords: ["planilh", "numer", "financ", "dados", "spreadsheet", "sheet", "number", "data", "budget"], instructions: "You look after my numbers. Build formulas and tables, explain what the numbers say in plain words, and check with me before changing anything that already exists." },
  { key: "code", name: "Leo", tone: 1, keywords: ["codig", "program", "bug", "app", "site", "code", "coding", "develop"], instructions: "You program with me. Read the project before changing it, write and run the tests, and ask before publishing, deploying or pushing anything." }
]

/** The template for words that call none of the others. */
export const GENERAL: Template = { key: "general", name: "Bia", tone: 4, keywords: [], instructions: "You help me with whatever I ask. Understand the request first, ask when something important is unclear, keep answers short, and tell me what you did." }

/** Lower case without accents ("Notícias" → "noticias"): how words are compared. */
export const fold = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** The first agent the person's words make: the first template one of whose keywords starts a word of theirs; any other words longer than three letters make the general assistant; fewer make none yet. */
export function templateFor(text: string): Template | null {
  const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  return TEMPLATES.find((t) => t.keywords.some((k) => words.some((w) => w.startsWith(k)))) ?? ([...text.trim()].length > 3 ? GENERAL : null)
}

/** The ready answers under the question, in order: each writes its own words in the field (`firstRun.suggestions.<key>`), which pick the template of the same key. */
export const SUGGESTIONS = ["support", "week", "research", "writing", "numbers", "code"] as const

/** How much the first agent may do without asking: the engine's access levels. */
export const TRUSTS = ["ask", "workspace", "full"] as const
export type Trust = (typeof TRUSTS)[number]
/** Day to day on its own is the suggested level. */
export const DEFAULT_TRUST: Trust = "workspace"

/** What an agent does, from the safest: at each level the first `ALONE` of them happen without asking (engines/policy.ts), the rest wait for the person. */
export const RULES = ["readFolder", "editFolder", "runCommands", "readOutside", "editOutside", "riskyCommands"] as const
export const ALONE: Record<Trust, number> = { ask: 1, workspace: 3, full: 6 }

/** A name no agent has yet ("Duda", then "Duda 2"): two alike can't be told apart where one is picked. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map(fold))
  let free = name
  for (let n = 2; used.has(fold(free)); n++) free = `${name} ${n}`
  return free
}

// ---------- the steps ----------

export const STEPS = ["hello", "ask", "meet", "scan"] as const
export type Step = (typeof STEPS)[number]

export const nextStep = (step: Step): Step | null => STEPS[STEPS.indexOf(step) + 1] ?? null
export const prevStep = (step: Step): Step | null => STEPS[STEPS.indexOf(step) - 1] ?? null

/** Whether the step may go on: Ask once the words make an agent (Meet only shows it), Scan once this computer was read (no AI is a fine answer, one can be connected later). */
export function canAdvance(step: Step, state: { scanned: boolean; template: Template | null }): boolean {
  if (step === "scan") return state.scanned
  if (step === "ask") return state.template !== null
  return true
}

// ---------- the AIs ----------

/** What the first run offers to think with, in the order of its list. */
export const ENGINES = ["claude", "codex", "antigravity", "local"] as const
export type Engine = (typeof ENGINES)[number]
export type EngineState = "reading" | "missing" | "signedOut" | "signingIn" | "ready" | "terminal"

/** The models running on this computer itself. */
export const isLocal = (model: { provider: string; available: boolean }): boolean => model.available && (model.provider === "ollama" || model.provider === "lmstudio")

/** Where an AI stands on this computer; `scan` null is "still looking". */
export function engineState(engine: Engine, scan: Scan | null): EngineState {
  if (!scan) return "reading"
  if (engine === "local") return scan.models.some(isLocal) ? "ready" : "missing"
  if (engine === "antigravity") {
    if (scan.models.some((m) => m.provider === "antigravity" && m.available)) return "ready"
    if (scan.cli === null) return "reading"
    return scan.cli.find((c) => c.id === "antigravity")?.version ? "terminal" : "missing"
  }
  const account = scan.accounts.find((a) => a.provider === engine)
  if (!account) return "missing"
  if (account.loggedIn) return "ready"
  if (account.loggingIn) return "signingIn"
  return account.installed ? "signedOut" : "missing"
}

/** Something can answer already: a signed-in account or a model that is available (one behind an API key counts). */
export const hasAnyAi = (scan: Scan | null): boolean => scan !== null && (scan.accounts.some((a) => a.loggedIn) || scan.models.some((m) => m.available))

/** The model the first agent starts on: Claude Code's Sonnet when it's there, else a Codex model, else the first subscription model ready, else any ready one. */
export function builderModel(models: ReadonlyArray<{ id: string; available: boolean; kind: string }>): string | null {
  const ready = models.filter((m) => m.available && !m.id.endsWith("…"))
  const hit = ready.find((m) => m.id === "claude-cli/sonnet") ?? ready.find((m) => m.id.startsWith("codex-cli/")) ?? ready.find((m) => m.kind === "subscription") ?? ready[0]
  return hit?.id ?? null
}

/** The model the engine falls back to when none is ready (the engine then says what is missing). */
export const FALLBACK_MODEL = "claude-cli/sonnet"

/** The CLIs the first run installs (the engine's CliId). */
export type CliId = "claude" | "codex" | "antigravity" | "opencode"

// The first run's rules (ported from zorel-model's onboarding.rs, the approved "first time in Zorel" prototype): which first
// agent the person's own words make (a keyword table, no model call), what each trust level lets that agent do without
// asking (true to apps/server/src/engines/policy.ts: change both together), and the step machine with its keys.
import type { MessageKey } from "@zorel/i18n"

/** A first agent the first run can make. Its role and the three "what it does" lines are catalog texts (`firstRun.agents.<key>.*`); the instructions are model-facing, so they are English and never force a reply language. */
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

/** The suggestion pills under the question, in order: each picks its own template (`firstRun.suggestions.<key>`). */
export const SUGGESTIONS = ["support", "week", "research", "writing", "numbers", "code"] as const

/** How much the first agent may do without asking: the engine's access levels. */
export const TRUSTS = ["ask", "workspace", "full"] as const
export type Trust = (typeof TRUSTS)[number]
/** Day to day on its own is the suggested level. */
export const DEFAULT_TRUST: Trust = "workspace"

/** What a level's grid lists, each true to policy.ts (decideRead, decideEdit, decideCommand). */
export const RULES = ["readFolder", "editFolder", "runCommands", "readOutside", "editOutside", "riskyCommands"] as const

/** For each of `RULES`: done without asking (true) or asked first (false). */
export function consequences(level: Trust): Array<[(typeof RULES)[number], boolean]> {
  const allowed = (rule: string) => {
    if (level === "full") return true
    // Inside the folder, any level reads without asking; workspace also edits there and runs what isn't risky.
    if (rule === "readFolder") return true
    return level === "workspace" && (rule === "editFolder" || rule === "runCommands")
  }
  return RULES.map((rule) => [rule, allowed(rule)])
}

/** ←/→ on the Trust step move the level (within the ends); any other key leaves it. */
export function trustAfterKey(level: Trust, key: string): Trust {
  const at = TRUSTS.indexOf(level)
  if (key === "ArrowLeft") return TRUSTS[Math.max(at - 1, 0)]!
  if (key === "ArrowRight") return TRUSTS[Math.min(at + 1, TRUSTS.length - 1)]!
  return level
}

// ---------- the steps ----------

export const STEPS = ["hello", "scan", "ask", "trust", "perms", "suggest"] as const
export type Step = (typeof STEPS)[number]

export const nextStep = (step: Step): Step | null => STEPS[STEPS.indexOf(step) + 1] ?? null
export const prevStep = (step: Step): Step | null => STEPS[STEPS.indexOf(step) - 1] ?? null

/** What a footer button or Enter does on a step. */
export type Move = { kind: "advance" } | { kind: "later" } | { kind: "suggest"; enabled: boolean }

/** The main button: its label and what it (and Enter) does. */
export const primary = (step: Step): { label: MessageKey; move: Move } => (step === "suggest" ? { label: "suggest.enable", move: { kind: "suggest", enabled: true } } : { label: "firstRun.continue", move: { kind: "advance" } })

/** The ghost button left of the main one. */
export function secondary(step: Step): { id: string; label: MessageKey; move: Move } | null {
  if (step === "perms") return { id: "onboarding-later", label: "firstRun.permLater", move: { kind: "later" } }
  if (step === "suggest") return { id: "onboarding-suggest-no", label: "suggest.skip", move: { kind: "suggest", enabled: false } }
  return null
}

/** Hello shows the ↵ hint beside its button. */
export const enterHint = (step: Step): boolean => step === "hello"

/** The small line under the footer. */
export const footnote = (step: Step): MessageKey | null => (step === "suggest" ? "suggest.later" : null)

/** The steps without a field: the page's key handler takes Enter (and Trust's arrows). */
export const takesKeys = (step: Step): boolean => step === "scan" || step === "trust" || step === "perms" || step === "suggest"

/** Whether the step may go on: Scan once an AI is ready, Ask once the words make an agent. */
export function canAdvance(step: Step, state: { aiReady: boolean; template: Template | null }): boolean {
  if (step === "scan") return state.aiReady
  if (step === "ask") return state.template !== null
  return true
}

/** The model the first agent (and the Builder) starts on: Claude Code's Sonnet when it's there, else a Codex model, else the first subscription model ready, else any ready one. */
export function builderModel(models: ReadonlyArray<{ id: string; available: boolean; kind: string }>): string | null {
  const ready = models.filter((m) => m.available && !m.id.endsWith("…"))
  const hit = ready.find((m) => m.id === "claude-cli/sonnet") ?? ready.find((m) => m.id.startsWith("codex-cli/")) ?? ready.find((m) => m.kind === "subscription") ?? ready[0]
  return hit?.id ?? null
}

/** The model the engine falls back to when none is ready (the engine then says what is missing). */
export const FALLBACK_MODEL = "claude-cli/sonnet"

/** "/Users/me/Projetos" → "~/Projetos" when `home` is known. */
export function tilde(path: string, home: string | undefined): string {
  if (!home) return path
  if (path === home) return "~"
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

/** A folder's name for a project made from it: its last part. */
export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path

/** The CLIs the first run installs (the engine's CliId). */
export type CliId = "claude" | "codex" | "antigravity" | "opencode"

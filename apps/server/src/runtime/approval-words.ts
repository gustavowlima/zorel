// What an approval card says in plain words (spec 021 M3, the phone's Pendências): what the agent wants to do (after
// "{agent} wants to"), what happens if the person approves, and the approve button's verb. Each is a key of
// packages/i18n with its values, so every device words it in its own language.
// The words come only from what the server knows about the call: its kind, and what the runtime marked (`about`):
// which of Zorel's own tools it is, a connector or another computer with the name the person gave it and the host it
// goes to. Never from text the agent wrote, and never from the tool's name: an engine names its own tools (ACP passes
// the agent's title), so a request from an engine is worded by its kind alone. An agent can't word its own request to
// look harmless. What the agent wrote is the preview: shown as it is, with secrets masked.
import type { Phrase, ProposalOf } from "@zorel/contracts/events"
import type { MessageKey } from "@zorel/i18n"
import { Effect } from "effect"
import type { NativeApproval } from "#server/engines/session"
import type { AccessPhrase } from "#server/access/permissions"
import { redact } from "#server/lib/observability"
import type { ApprovalWords } from "#server/schema"

// What the call site knows beyond the tool's name (the runtime fills it; the agent and the engines never do).
export type ApprovalAbout =
  | { readonly what: "zorel"; readonly tool: ZorelTool; readonly change?: AccessPhrase | undefined } // one of Zorel's own tools, marked where the runtime handles it; an access request says what it changes
  | { readonly what: "connector"; readonly connector: string; readonly tool: string } // an MCP server's tool, as configured
  | { readonly what: "host"; readonly host: string } // another computer over SSH: trusting its key, or a command there
  | { readonly what: "task"; readonly target: string } // a teammate with wider access gets a task
  | { readonly what: "routine"; readonly action: "create" | "remove"; readonly clock?: RoutineClock | undefined }
  | { readonly what: "wait"; readonly network: boolean; readonly minutes: number } // a command left running (spec 063)
  | { readonly what: "whatsapp"; readonly contact: string } // a message to someone, by name and the end of their number (spec 065)
  | { readonly what: "vault"; readonly ask: "use" | "add"; readonly login: string; readonly host: string } // a saved login, named by the person (spec 048)
// When a proposed routine or reminder runs, read from its schedule: the card says it with the zone, so nobody has to read a cron.
export type RoutineClock = { readonly runs: "daily" | "weekdays" | "first" | "reminder"; readonly date: string; readonly time: string; readonly zone: string }
const CLOCK_TITLES = { daily: "approval.titles.routineDaily", weekdays: "approval.titles.routineWeekdays", first: "approval.titles.routineFirst", reminder: "approval.titles.reminder" } as const
export type ZorelTool = "agents" | "preview" | "page" | "access" | "desktop" | "browser"

export type ApprovalRequest = Pick<NativeApproval, "kind" | "tool" | "summary" | "args"> & {
  readonly proposal?: ProposalOf | null | undefined
  readonly about?: ApprovalAbout | undefined
}

export const PREVIEW_MAX = 2000
const PARAM_MAX = 80

// A value inside a sentence: one line, no control or invisible format characters (U+202E would turn the text around),
// short. A cut shows "…": at the start for a host, whose end is the domain that matters ("…evil.example"), at the end
// for anything else.
const TAILS = new Set(["host"])
const clean = (name: string, text: string) => {
  const line = text
    .replace(/\p{Cf}+/gu, "")
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (line.length <= PARAM_MAX) return line
  return TAILS.has(name) ? `…${line.slice(line.length - PARAM_MAX + 1)}` : `${line.slice(0, PARAM_MAX - 1)}…`
}
const phrase = (key: MessageKey, params?: Record<string, string>): Phrase =>
  params ? { key, params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, clean(k, v)])) } : { key }

// "instagram_publishPost" on the connector "Instagram" → "publish post": the tool's own words, the connector's name left
// out. The card quotes them as the connector's ("for what it calls …"): they're its claim, not Zorel's.
const toolWords = (tool: string) => tool.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
export function actionOf(connector: string, tool: string): string {
  const own = toolWords(connector).join("")
  const words = toolWords(tool)
  return (words.length > 1 && words[0] === own ? words.slice(1) : words).join(" ")
}

const words =(title: MessageKey, consequence?: MessageKey, actionLabel?: MessageKey, params?: Record<string, string>): ApprovalWords => ({
  title: phrase(title, params),
  ...(consequence && { consequence: phrase(consequence, params) }),
  ...(actionLabel && { actionLabel: phrase(actionLabel) })
})

const VAULT_WORDS = {
  use: (login: string, host: string) => words("approval.titles.vaultUse", "approval.consequences.vaultUse", "approval.actions.allow", { login, host }),
  add: (_: string, host: string) => words("approval.titles.vaultAdd", "approval.consequences.vaultAdd", undefined, { host })
} as const

// Zorel's own tools, by the runtime's marker.
function zorelWords(tool: ZorelTool, proposal: ProposalOf | null | undefined): ApprovalWords {
  switch (tool) {
    case "agents":
      return proposal?.kind === "update"
        ? words("approval.titles.changeAgent", "approval.consequences.changeAgent", "approval.actions.save")
        : words("approval.titles.createAgents", "approval.consequences.createAgents", "approval.actions.create")
    case "preview":
      return words("approval.titles.preview", "approval.consequences.preview", "approval.actions.start")
    case "page":
      return words("approval.titles.page", "approval.consequences.page", "approval.actions.save")
    case "access":
      return words("approval.titles.access", "approval.consequences.access", "approval.actions.allow")
    case "desktop":
      return words("approval.titles.desktop", "approval.consequences.desktop")
    case "browser":
      return words("approval.titles.browser", "approval.consequences.browser")
  }
}

export function wordsFor(req: ApprovalRequest): ApprovalWords {
  const { kind, about, proposal } = req
  if (kind === "question") return words("approval.titles.question")
  if (about?.what === "zorel" && about.tool === "access" && about.change)
    return { title: phrase(about.change.key, about.change.params), consequence: phrase("approval.consequences.access"), actionLabel: phrase("approval.actions.allow") }
  if (about?.what === "vault") return VAULT_WORDS[about.ask](about.login, about.host)
  if (about?.what === "whatsapp") return words("approval.titles.whatsapp", "approval.consequences.whatsapp", "approval.actions.send", { contact: about.contact })
  if (about?.what === "zorel") return zorelWords(about.tool, proposal)
  if (about?.what === "wait") return words(about.network ? "approval.titles.waitOnline" : "approval.titles.wait", "approval.consequences.wait", "approval.actions.run", { minutes: String(about.minutes) })
  // A connector (S9): it names its own tools and Zorel can't check what they do (name, description and hints all come
  // from it), so the title quotes the action as the connector's name for it and the button stays the plain approve
  // one. A verb there would be Zorel vouching for the name: "save_draft" that publishes would read "Save".
  if (about?.what === "connector") {
    const params = { connector: about.connector, action: actionOf(about.connector, about.tool) }
    return { title: phrase("approval.titles.connector", params), consequence: phrase("approval.consequences.connector", params) }
  }
  if (about?.what === "host")
    return kind === "network"
      ? words("approval.titles.trustHost", "approval.consequences.trustHost", "approval.actions.trust", { host: about.host })
      : words("approval.titles.remoteCommand", "approval.consequences.remoteCommand", "approval.actions.run", { host: about.host })
  if (about?.what === "task") return words("approval.titles.task", "approval.consequences.task", undefined, { target: about.target })
  if (about?.what === "routine")
    return about.action === "create"
      ? words(about.clock ? CLOCK_TITLES[about.clock.runs] : "approval.titles.createRoutine", "approval.consequences.createRoutine", "approval.actions.create", about.clock && { date: about.clock.date, time: about.clock.time, zone: about.clock.zone })
      : words("approval.titles.removeRoutine", "approval.consequences.removeRoutine", "approval.actions.remove")
  // No marker: an engine's request (or one from before the markers), worded by its kind alone, no name in the sentence.
  if (kind === "command") return words("approval.titles.command", "approval.consequences.command", "approval.actions.run")
  if (kind === "edit") return words("approval.titles.edit", "approval.consequences.edit")
  if (kind === "network") return words("approval.titles.network", "approval.consequences.network")
  return words("approval.titles.tool", "approval.consequences.tool")
}

const masked = (text: string) => Effect.promise(() => redact(text)) // the secret rules' library answers with a promise

// Exactly what will be done or sent (the question, for a question), secrets masked, at most PREVIEW_MAX characters.
const clip = (text: string) => (text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX - 1)}…` : text)
export const previewOf = (req: Pick<ApprovalRequest, "kind" | "summary" | "args">) => Effect.map(masked(req.kind === "question" ? req.summary : req.args), clip)

// What a new card stores: its plain words, the preview, and its summary and args masked in full (the card's text is
// for reading; the action itself runs with what the agent passed). Every client then gets them masked, the phone too.
export const describe = Effect.fnUntraced(function* (req: ApprovalRequest) {
  const [summary, args] = yield* Effect.all([masked(req.summary), masked(req.args)], { concurrency: 2 })
  return { words: wordsFor(req), preview: clip(req.kind === "question" ? summary : args), summary, args }
})

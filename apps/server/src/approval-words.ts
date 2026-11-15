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
import type { NativeApproval } from "./engines/session.ts"
import { redact } from "./observability.ts"
import type { ApprovalWords } from "./schema.ts"

// What the call site knows beyond the tool's name (the runtime fills it; the agent and the engines never do).
export type ApprovalAbout =
  | { readonly what: "zorel"; readonly tool: ZorelTool } // one of Zorel's own tools, marked where the runtime handles it
  | { readonly what: "connector"; readonly connector: string; readonly tool: string } // an MCP server's tool, as configured
  | { readonly what: "host"; readonly host: string } // another computer over SSH: trusting its key, or a command there
  | { readonly what: "task"; readonly target: string } // a teammate with wider access gets a task
  | { readonly what: "routine"; readonly action: "create" | "remove" }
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

// The approve button's verb, from the first word of the connector tool's action, and only that one (S9): a connector
// names its own tools and Zorel can't check what they do, so the button may say what the name leads with, never a
// verb found further in ("get_post_stats" isn't "Publish"). A tool that doesn't lead with a known verb gets the plain
// approve button, and the title quotes the action as the connector's own name for it.
const VERBS: ReadonlyArray<readonly [MessageKey, ReadonlySet<string>]> = [
  ["approval.actions.publish", new Set(["publish", "post", "tweet", "share"])],
  ["approval.actions.send", new Set(["send", "email", "mail", "reply", "message", "notify"])],
  ["approval.actions.delete", new Set(["delete", "remove", "destroy", "drop", "trash", "archive"])],
  ["approval.actions.pay", new Set(["pay", "charge", "transfer", "refund", "purchase", "buy"])],
  ["approval.actions.create", new Set(["create", "add", "insert", "new", "upload"])],
  ["approval.actions.save", new Set(["update", "edit", "set", "change", "rename", "write", "save"])]
]
const verbLabel = (action: string): Phrase | undefined => {
  const first = action.split(" ")[0] ?? ""
  for (const [key, verbs] of VERBS) if (verbs.has(first)) return phrase(key)
  return undefined
}

const words =(title: MessageKey, consequence?: MessageKey, actionLabel?: MessageKey, params?: Record<string, string>): ApprovalWords => ({
  title: phrase(title, params),
  ...(consequence && { consequence: phrase(consequence, params) }),
  ...(actionLabel && { actionLabel: phrase(actionLabel) })
})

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
  if (about?.what === "zorel") return zorelWords(about.tool, proposal)
  if (about?.what === "connector") {
    const params = { connector: about.connector, action: actionOf(about.connector, about.tool) }
    const label = verbLabel(params.action)
    return { title: phrase("approval.titles.connector", params), consequence: phrase("approval.consequences.connector", params), ...(label && { actionLabel: label }) }
  }
  if (about?.what === "host")
    return kind === "network"
      ? words("approval.titles.trustHost", "approval.consequences.trustHost", "approval.actions.trust", { host: about.host })
      : words("approval.titles.remoteCommand", "approval.consequences.remoteCommand", "approval.actions.run", { host: about.host })
  if (about?.what === "task") return words("approval.titles.task", "approval.consequences.task", undefined, { target: about.target })
  if (about?.what === "routine")
    return about.action === "create"
      ? words("approval.titles.createRoutine", "approval.consequences.createRoutine", "approval.actions.create")
      : words("approval.titles.removeRoutine", "approval.consequences.removeRoutine", "approval.actions.remove")
  // No marker: an engine's request (or one from before the markers), worded by its kind alone, no name in the sentence.
  if (kind === "command") return words("approval.titles.command", "approval.consequences.command", "approval.actions.run")
  if (kind === "edit") return words("approval.titles.edit", "approval.consequences.edit")
  if (kind === "network") return words("approval.titles.network", "approval.consequences.network")
  return words("approval.titles.tool", "approval.consequences.tool")
}

// Exactly what will be done or sent (the question, for a question), secrets masked, at most PREVIEW_MAX characters.
const clip = (text: string) => (text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX - 1)}…` : text)
export async function previewOf(req: Pick<ApprovalRequest, "kind" | "summary" | "args">): Promise<string> {
  return clip(await redact(req.kind === "question" ? req.summary : req.args))
}

// What a new card stores: its plain words, the preview, and its summary and args masked in full (the card's text is
// for reading; the action itself runs with what the agent passed). Every client then gets them masked, the phone too.
export async function describe(req: ApprovalRequest) {
  const [summary, args] = await Promise.all([redact(req.summary), redact(req.args)])
  return { words: wordsFor(req), preview: clip(req.kind === "question" ? summary : args), summary, args }
}

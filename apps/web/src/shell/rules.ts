// Pure rules the shell, Home and the inbox share (the GPUI zorel-model home/*): which approvals are questions, how a card
// is worded, the palette's matching, what waits on the person.
import { addressIn } from "@zorel/client"
import { phraseParams, t } from "@zorel/i18n"
import { fold } from "./crew"
import { agentName } from "./labels"
import type { Agent, Approval, Task, UncertainStep } from "./types"

// ---------- palette (home/palette.rs) ----------

/** Characters a message search needs before it runs. */
const SEARCH_MIN_CHARS = 2
/** How long typing must pause before the messages are searched, in milliseconds. */
export const SEARCH_PAUSE_MS = 180

/** What is typed, trimmed, without case or accents: the form every match compares. */
export const query = (typed: string) => fold(typed.trim())
/** Whether `text` holds the query, ignoring case and accents; an empty query holds everything. */
export const holds = (text: string, q: string) => q === "" || fold(text).includes(q)
/** `text` cut around the first place it holds the query: before, the words as written, after. */
export function around(text: string, q: string): readonly [string, string, string] {
  const at = q && fold(text).length === text.length ? fold(text).indexOf(q) : -1 // folding kept every letter's place
  return at < 0 ? [text, "", ""] : [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)]
}
/** Whether the messages are searched for this query (two characters or more, counted as characters). */
export const searchesMessages = (q: string) => [...q].length >= SEARCH_MIN_CHARS

// ---------- approvals (home/inbox.rs) ----------

/** A question in words (zorel_ask_user). A routine's "Ask me" step is not one: it is a yes or no. */
export const isQuestion = (a: Approval) => a.kind === "question" && !a.runStepId
/** A routine's "Ask me" step: a yes or no on the text the next steps get, which can be edited before it is approved. */
export const isAskMe = (a: Approval) => a.kind === "question" && !!a.runStepId
/** A service an agent needs that is not connected (the server's `zorel_connect` approval; summary: its name): a Connect card, not a yes or no. */
export const CONNECT_TOOL = "zorel_connect"
export const isConnect = (a: Approval) => a.tool === CONNECT_TOOL
/** What to call it: an MCP server asked by its address is its host. */
export const serviceName = (service: string): string => {
  const at = addressIn(service)
  return at && URL.canParse(at) ? new URL(at).hostname : service
}
/** A login an agent needs for a site (summary: the site): a card that saves it, not a yes or no. */
export const isLoginRequest = (a: Approval) => a.tool === "zorel_vault_request"

/** A server phrase (an approval's title or consequence) in the interface language. */
export function actionOf(phrase: NonNullable<Approval["title"]>): string {
  // The key is a catalog key the server picked; a key this build does not know shows as it is.
  return t(phrase.key as never, phraseParams(phrase.params))
}

const names = (agents: readonly { name: string }[]) => agents.map((a) => a.name).join(", ")

/** A card's title: a proposal worded from its data, else the server's words for the request, else the summary. */
export function approvalTitle(a: Approval, by: string): string {
  const p = a.proposal
  if (p?.kind === "create") {
    return p.agents.length === 1
      ? t("approval.proposesAgent", { agent: by, name: names(p.agents) })
      : t("approval.proposesTeam", { agent: by, count: p.agents.length, names: names(p.agents) })
  }
  if (p?.kind === "update") return t("approval.proposesChanges", { agent: by, name: p.name })
  if (a.title) return t("approval.wantsAction", { agent: by, title: actionOf(a.title) })
  if (a.summary) return a.summary
  return t("approval.wantsTo", { agent: by, tool: a.tool })
}

/** Exactly what a request will do, to read before saying yes: the command, an edit as the lines it takes out and puts in, else its arguments. */
export function requestText(a: Pick<Approval, "kind" | "args" | "summary">): string {
  if (a.kind !== "edit") return a.args || a.summary
  try {
    const edit = JSON.parse(a.args) as Record<string, unknown>
    const lines = (text: unknown, mark: string) => (typeof text === "string" && text !== "" ? text.split("\n").map((line) => `${mark} ${line}`) : [])
    const body = [...lines(edit.old_string, "-"), ...lines(edit.new_string ?? edit.content, "+")]
    return typeof edit.file_path === "string" && body.length > 0 ? [edit.file_path, ...body].join("\n") : a.args
  } catch {
    return a.args || a.summary // cut by the server (too long), or not JSON
  }
}

/** How what a request holds is read: a command or an address as code, a change as its lines, an object as its fields, the rest as text. */
export type RequestBody = { look: "code" | "diff" | "text"; text: string } | { look: "fields"; fields: ReadonlyArray<readonly [name: string, value: string]> }

const fieldsOf = (text: string): [string, string][] | undefined => {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
    return Object.entries(value).map(([name, v]) => [name, typeof v === "string" ? v : JSON.stringify(v, null, 2)])
  } catch {
    return undefined // plain text, or cut by the server (too long)
  }
}

/** What a card shows between its title and its buttons; undefined when the title says it all. */
export function requestBody(a: Approval): RequestBody | undefined {
  if (!a.args && !a.title) return undefined // its summary is the title
  const text = requestText(a)
  if (a.kind === "edit" && text !== a.args) return { look: "diff", text }
  const fields = fieldsOf(text)
  if (fields) return fields.length > 0 ? { look: "fields", fields } : undefined
  return text.trim() ? { look: a.kind === "command" || a.kind === "network" || a.kind === "edit" || a.cwd ? "code" : "text", text } : undefined
}

/** A decided card's short title: a proposal as "New agent: Rex" or "Changes to Rex", else the summary, else the tool. */
export function receiptTitle(a: Approval): string {
  const p = a.proposal
  if (p?.kind === "create" && a.tool === "zorel_create_agent") {
    return p.agents.length > 1 ? t("approval.newTeam", { names: names(p.agents) }) : t("approval.newAgent", { name: names(p.agents) })
  }
  if (p?.kind === "update" && a.tool === "zorel_update_agent") return t("approval.changesTo", { name: p.name })
  return a.summary || a.tool
}

/** The line under a card's name: the chat's title, the project and the age, the ones known, joined with a dot. */
export const contextLine = (...parts: (string | undefined)[]) => parts.filter((p) => p).join(" · ")

/** The options of a question (its args are JSON with `options`); blank ones are left out. */
export function optionsOf(a: Pick<Approval, "args">): string[] {
  try {
    const options = (JSON.parse(a.args) as { options?: unknown }).options
    return Array.isArray(options) ? options.filter((o): o is string => typeof o === "string" && o.trim() !== "") : []
  } catch {
    return []
  }
}

/** "Allow" → "Allow"; the first letter in capitals, for a phrase that follows "wants to". */
export const capitalized = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text)

// ---------- tasks (tasks.rs) ----------

/** Your turn: the agent reported done and the person has not closed it yet. */
export const isYours = (task: Task) => task.closed === null && task.outcome === "done"
/** The chat where a task's work is: its own, else the one it came from. */
export const workChat = (task: Task) => task.taskChatId ?? task.chatId
/** What waits on the person: approvals, questions, uncertain steps and delivered tasks. */
export type ReviewItem =
  | { kind: "card"; key: string; approval: Approval; at: number }
  | { kind: "check"; key: string; step: UncertainStep; at: number }
  | { kind: "yours"; key: string; task: Task; at: number }

export function reviewItems(approvals: readonly Approval[], checks: readonly UncertainStep[], tasks: readonly Task[]): ReviewItem[] {
  return [
    ...approvals.map((approval): ReviewItem => ({ kind: "card", key: approval.id, approval, at: approval.createdAt })),
    ...checks.map((step): ReviewItem => ({ kind: "check", key: `check-${step.runId}-${step.stepId}`, step, at: step.at })),
    ...tasks.filter(isYours).map((task): ReviewItem => ({ kind: "yours", key: `yours-${task.id}`, task, at: task.updatedAt }))
  ].sort((a, b) => Number(a.kind === "yours") - Number(b.kind === "yours") || b.at - a.at)
}

// ---------- Home's feed (home/feed.rs) ----------

export type Section = "needsYou" | "working" | "brief"
export type Shown = "loading" | "failed" | "rows"
type BriefState = { kind: "loading" } | { kind: "failed" } | { kind: "rows"; count: number }
type HomeFeed = { kind: "start" } | { kind: "sections"; sections: [Section, Shown][] }

/** The brief's rows: one per run that needs the person, one per run that found something, the quiet ones, the next run. */
export const briefRows = (needs: number, found: number, quiet: number, nextRun: boolean) => needs + found + (quiet > 0 ? 1 : 0) + (nextRun ? 1 : 0)

/**
 * What Home shows under the box, decided without drawing: each section's state in order, or one "Start here" block.
 * While the lists load the skeletons show (never a false "all clear"); a section with nothing in it isn't drawn; with
 * all three empty and loaded, "Start here" stands in. A project's new chat has no brief and no "Start here".
 */
export function feedIn(
  scope: "all" | "project",
  facts: { listsLoaded: boolean; waiting: number; working: number; brief: BriefState }
): HomeFeed {
  const list = (n: number): Shown | undefined => (!facts.listsLoaded ? "loading" : n === 0 ? undefined : "rows")
  const brief = ((): Shown | undefined => {
    if (scope === "project") return undefined
    if (facts.brief.kind === "loading") return "loading"
    if (facts.brief.kind === "failed") return "failed"
    return facts.brief.count === 0 ? undefined : "rows"
  })()
  const sections = (
    [
      ["needsYou", list(facts.waiting)],
      ["working", list(facts.working)],
      ["brief", brief]
    ] as const
  ).flatMap(([section, shown]): [Section, Shown][] => (shown ? [[section, shown]] : []))
  return scope === "all" && sections.length === 0 ? { kind: "start" } : { kind: "sections", sections }
}

/** The engine tells how a run broke in English: the screens say it in the interface's words, and the run's own page keeps the details. */
export function runBroke(summary: string): { how: "failed" | "stopped"; detail: string } | undefined {
  if (summary === "The run was stopped") return { how: "stopped", detail: "" }
  const detail = /^The run failed: (.*)$/s.exec(summary)?.[1]
  return detail === undefined ? undefined : { how: "failed", detail }
}

/** The dot beside an unread run: warning for one that waits for the person, muted for the rest; none once opened. */
export const unreadDot = (run: { readAt: number | null; outcome: string | null }): "waiting" | "muted" | undefined =>
  run.readAt !== null ? undefined : run.outcome === "needs" ? "waiting" : "muted"

/** Whether a run opens its own page (a flow run, with a version) rather than its chat. */
export const opensRunPage = (run: { version?: number | null }) => run.version != null

export const who = (agents: readonly Agent[], id: string | null) => agentName(agents, id)

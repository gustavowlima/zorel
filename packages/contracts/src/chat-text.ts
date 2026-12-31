// What a message's text and steps carry that every client draws as more than text: the message it answers, a teammate's report
// on a task, the artifacts a reply made and an agent's open proposal. Pure, so the computer and the phone read them the same way.
import type { Step } from "./entities"
import type { Approval } from "./events"

// Answering one message: what is sent opens with that message's first words as a one-line Markdown quote, so the agent and
// every client read what the answer is about, with nothing new to store. The chat shows the quote as a card in the bubble.
export interface Quote {
  /** Who wrote it; undefined: the person who now quotes their own message. */
  who: string | undefined
  text: string
}

const MAX = 200
const QUOTED = /^> (?:\*\*([^*\n]+):\*\* )?([^\n]+)\n\n([\s\S]*)$/

/** A message in one plain line. Its "@" and "$" go: a quote must not call an agent or a skill. */
function plain(message: string): string {
  const { text } = readQuote(message)
  const words = text.replace(/```[\s\S]*?(```|$)/g, " ").trim() || text.replace(/```\w*/g, " ")
  return words
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/(?<![\p{L}\p{N}_.-])@(?=[\p{L}\p{N}])|\$(?=\p{L})/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The first words of a message, or of one of its bubbles. */
export function excerpt(message: string): string {
  const line = plain(message)
  const letters = [...line]
  return letters.length > MAX ? `${letters.slice(0, MAX).join("").trimEnd()}…` : line
}

/** Whether the quote was taken from this message. */
export const isFrom = (quote: Quote, message: string): boolean => plain(message).includes(quote.text.replace(/…$/, ""))

export const withQuote = (quote: Quote, text: string): string => `> ${quote.who ? `**${quote.who.replace(/\*/g, "")}:** ` : ""}${quote.text}\n\n${text}`

/** A sent text back in its two parts. A longer quote someone typed by hand stays in the text, where it shows whole. */
export function readQuote(message: string): { quote?: Quote; text: string } {
  const found = QUOTED.exec(message)
  if (!found || [...found[2]!].length > MAX + 1) return { text: message }
  return { quote: { who: found[1], text: found[2]! }, text: found[3]! }
}

// ---------- a teammate's report on a task (task.rs) ----------

type ReportStatus = "done" | "partial" | "blocked"
export interface Report {
  status: ReportStatus
  result: string
  evidence: string
  task: string
}

const tidy = (text: string) => text.trim().replace(/[.;,]+$/, "").trim()

/** The task chat a message closes with a link to ("[Open the task](#/chat/id)"), as the server ends every report. */
export function taskLinkOf(text: string): string | undefined {
  return /\[[^\]]*\]\(#\/chat\/([\p{L}\p{N}_-]+)\)$/u.exec(text.trimEnd())?.[1]
}

/** A teammate's report, when the text keeps the shape "Status: … Result: … Evidence: …" and ends with the task's link; anything else stays plain text. */
export function report(text: string): Report | undefined {
  const task = taskLinkOf(text)
  if (!task) return undefined
  const body = text.trimEnd()
  const start = body.lastIndexOf("[")
  // Labels may come bold either way ("**Status:**" or "**Status**:").
  const head = body.slice(0, start).replaceAll("**", "")
  const status = /^\s*status\s*:\s*(done|partial|blocked)/i.exec(head)?.[1]?.toLowerCase() as ReportStatus | undefined
  if (!status) return undefined
  const result = /result\s*:/i.exec(head)
  if (!result) return undefined
  const after = head.slice(result.index + result[0].length)
  const evidence = /evidence/i.exec(after)
  if (!evidence) return { status, result: tidy(after), evidence: "", task }
  const rest = after.slice(evidence.index + evidence[0].length).trimStart()
  return { status, result: tidy(after.slice(0, evidence.index)), evidence: tidy(rest.startsWith(":") ? rest.slice(1) : rest), task }
}

// ---------- the artifacts a reply made or changed ----------
// Their ids, as its artifact steps carry them (`{"artifact": id}`), once each, in order.

const WRITES = /^zorel_(artifact|doc|sheet|board|page|table)_/

function idOf(step: Pick<Step, "tool" | "status" | "args">): string | undefined {
  if (step.status !== "ok" || !WRITES.test(step.tool)) return undefined
  try {
    const id = (JSON.parse(step.args) as { artifact?: unknown } | null)?.artifact
    return typeof id === "string" && id !== "" ? id : undefined
  } catch {
    return undefined // a step recovered after a restart keeps its args cut short: no card
  }
}

export const artifactsOf = (steps: ReadonlyArray<Pick<Step, "tool" | "status" | "args">>): string[] => [...new Set(steps.flatMap((s) => idOf(s) ?? []))]

/** The open agent proposal: the latest `zorel_create_agent` request (any agent may propose, always through this card). */
export const proposalOf = <A extends Pick<Approval, "tool">>(approvals: ReadonlyArray<A>): A | undefined => [...approvals].reverse().find((a) => a.tool === "zorel_create_agent")

// ---------- copies ----------
// Agents working in a copy of their own (spec 016): an agent that edited the same git project at the
// same time got a worktree on its own branch. A copy waits while its owner's turn runs in the chat, so the person is asked
// only once the work is done.
export interface Copy {
  agentId: string
  name: string
  branch: string
}

/** The copies to show now: each agent's, except those whose agent still works here and those about to join the project by themselves, by name. */
export function shownCopies(worktrees: Readonly<Record<string, { branch: string; ready?: boolean | undefined }>>, working: ReadonlyArray<string>, nameOf: (agentId: string) => string): Copy[] {
  return Object.entries(worktrees)
    .filter(([agentId, wt]) => !wt.ready && !working.includes(agentId))
    .map(([agentId, wt]) => ({ agentId, name: nameOf(agentId), branch: wt.branch }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

// ---------- the browser an agent used in a reply ----------

const DID = ["navigate", "read", "click", "type", "press", "hover", "select", "scroll", "wait", "back", "upload", "dialog"]
const didOf = (tool: string): string => {
  const did = tool.replace(/^browser_/, "").replace(/^snapshot$/, "read")
  return DID.includes(did) ? did : "steps"
}
/** The address a step opened; undefined when it says none (a step recovered after a restart keeps its args cut short). */
const urlOf = (args: string): string | undefined => {
  try {
    const url = (JSON.parse(args) as { url?: unknown } | null)?.url
    return typeof url === "string" && url ? url : undefined
  } catch {
    return undefined
  }
}

/** The page a browser step left open, as its result says it (browser-tools.ts pageLine): "Opened Shop — https://shop.example". */
const pageOf = (result: string) => {
  const [, title, url] = /^(?:Opened|Page:|.*\bNow:) (.*) — (https?:\S+)$/m.exec(result) ?? []
  return url ? { title: title === "(untitled)" ? undefined : title, url } : undefined
}

/** What one line of a result says was done, and on what: `Clicked "Buy".`, `Typed in "E-mail".`, `Opened Shop — https://…`. */
const SAID: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Opened (.*) — https?:\S+$/, "navigate"], [/^Clicked(?: "(.*?)")?\./, "click"], [/^Typed(?: in "(.*?)")?(?:\.| and)/, "type"], [/^Pressed (\S+)\./, "press"],
  [/^Hovered(?: "(.*?)")?\./, "hover"], [/^Selected (.*)\.$/, "select"], [/^Scrolled/, "scroll"], [/^"(.*)" is on the page/, "wait"], [/^Waited (.*)\.$/, "wait"]
]
const saidIn = (line: string): { did: string; about: string } | undefined => {
  for (const [form, did] of SAID) {
    const found = form.exec(line)
    if (found) return { did, about: found[1] === "(untitled)" ? "" : (found[1] ?? "") }
  }
  return undefined
}

/** Everything the reply did in the browser, in order (`did`: a key of `browser.card.did`); a call of many steps gives one each. */
export function browserActions(steps: ReadonlyArray<Pick<Step, "tool" | "result"> & { status: string }>): ReadonlyArray<{ did: string; about: string; status: string }> {
  return steps.filter((s) => s.tool.startsWith("browser_") && s.tool !== "browser_tabs").flatMap((s) => {
    if (s.tool === "browser_run") {
      const each = [...s.result.matchAll(/^\d+\. (.*)$/gm)].flatMap(([, line]) => saidIn(line!) ?? [])
      if (each.length > 0) return each.map((one) => ({ ...one, status: s.status }))
    }
    const line = s.result.split("\n", 1)[0]!
    return [{ did: didOf(s.tool), about: saidIn(line)?.about ?? (didOf(s.tool) === "read" ? pageOf(line)?.title ?? "" : ""), status: s.status }]
  })
}

/** Its last action (a key of `browser.card.did`) and the page it ended on, when a step says it; undefined: no page in this reply. */
export function browserUse(steps: ReadonlyArray<Pick<Step, "tool" | "args" | "result">>): { did: string; title: string | undefined; host: string | undefined } | undefined {
  // The tabs themselves (listed, changed, closed) are no page: only one opened at an address counts.
  const used = steps
    .filter((s) => s.tool.startsWith("browser_"))
    .map((s) => ({ tabs: s.tool === "browser_tabs", did: s.tool === "browser_tabs" ? "navigate" : didOf(s.tool), page: pageOf(s.result), asked: urlOf(s.args) }))
    .filter((s) => !s.tabs || s.asked)
    .reverse()
  if (!used[0]) return undefined
  const last = used.find((s) => s.page || (s.did === "navigate" && s.asked))
  const url = last?.page?.url ?? last?.asked
  return { did: used[0].did, title: last?.page?.title, host: url && (/^[a-z][a-z\d+.-]*:\/\/(?:[^/?#@]*@)?(?:www\.)?([^/?#:]+)/i.exec(url)?.[1] ?? url) }
}

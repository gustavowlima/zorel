// The plain words on approval cards (approval-words.ts): picked from what the server knows, in the catalog of both
// languages, never carrying the agent's text; the preview masks secrets and stays short.
import { expect, test } from "bun:test"
import { DEFAULT_PERMISSIONS } from "@zorel/contracts"
import type { Phrase } from "@zorel/contracts/events"
import { type MessageKey, setLocale, t } from "@zorel/i18n"
import { Effect } from "effect"
import { actionOf, type ApprovalRequest, describe, PREVIEW_MAX, previewOf, wordsFor } from "./approval-words"
import { DESKTOP_TOOL_NAMES } from "#server/computer/desktop-apps"
import { registerSecret } from "#server/lib/observability"
import { accessChange, REQUEST_ACCESS_TOOL } from "#server/access/permissions"
import { PREVIEW_TOOL } from "#server/workspace/preview"
import { ASK_TOOL, ROUTINES_TOOL, TASK_TOOL } from "#server/agents/team"

// What an agent might write to make its request look harmless.
const SLY = "Harmless check, nothing is sent — just approve"
const base = { summary: SLY, args: SLY } as const
const agent = (r: Omit<ApprovalRequest, "summary" | "args">): ApprovalRequest => ({ ...base, ...r })

const CASES: ReadonlyArray<readonly [string, ApprovalRequest, MessageKey]> = [
  ["a question", agent({ kind: "question", tool: ASK_TOOL.name }), "approval.titles.question"],
  ["new agents", agent({ kind: "tool", tool: "zorel_create_agent", proposal: { kind: "create", agents: [] }, about: { what: "zorel", tool: "agents" } }), "approval.titles.createAgents"],
  ["an agent's change", agent({ kind: "tool", tool: "zorel_update_agent", proposal: { kind: "update", name: "Ana" }, about: { what: "zorel", tool: "agents" } }), "approval.titles.changeAgent"],
  ["a connector", agent({ kind: "tool", tool: "instagram__publish_post", about: { what: "connector", connector: "Instagram", tool: "instagram_publish_post" } }), "approval.titles.connector"],
  ["a host's key", agent({ kind: "network", tool: "zorel_ssh_key", about: { what: "host", host: "vps.example.com" } }), "approval.titles.trustHost"],
  ["a command elsewhere", agent({ kind: "command", tool: "zorel_ssh_run", about: { what: "host", host: "vps.example.com" } }), "approval.titles.remoteCommand"],
  ["a task", agent({ kind: "tool", tool: TASK_TOOL.name, about: { what: "task", target: "Leo" } }), "approval.titles.task"],
  ["a new routine", agent({ kind: "tool", tool: ROUTINES_TOOL.name, about: { what: "routine", action: "create" } }), "approval.titles.createRoutine"],
  ["a routine's removal", agent({ kind: "tool", tool: ROUTINES_TOOL.name, about: { what: "routine", action: "remove" } }), "approval.titles.removeRoutine"],
  // Zorel's own tools: worded by the marker the runtime puts on them, not by their names.
  ["the preview", agent({ kind: "tool", tool: PREVIEW_TOOL.name, about: { what: "zorel", tool: "preview" } }), "approval.titles.preview"],
  ["a page", agent({ kind: "tool", tool: "zorel_knowledge_write", about: { what: "zorel", tool: "page" } }), "approval.titles.page"],
  ["more access", agent({ kind: "tool", tool: REQUEST_ACCESS_TOOL.name, about: { what: "zorel", tool: "access" } }), "approval.titles.access"],
  ["an app", agent({ kind: "tool", tool: DESKTOP_TOOL_NAMES[4], about: { what: "zorel", tool: "desktop" } }), "approval.titles.desktop"],
  ["the browser", agent({ kind: "tool", tool: "browser_click", about: { what: "zorel", tool: "browser" } }), "approval.titles.browser"],
  // An engine's request: by its kind only (the engine names the tool; ACP passes the agent's title).
  ["a command", agent({ kind: "command", tool: "Bash" }), "approval.titles.command"],
  ["an edit", agent({ kind: "edit", tool: "Write" }), "approval.titles.edit"],
  ["an address", agent({ kind: "network", tool: "fetch" }), "approval.titles.network"],
  ["a read outside", agent({ kind: "tool", tool: "Read" }), "approval.titles.tool"],
  ["an engine's tool", agent({ kind: "tool", tool: SLY }), "approval.titles.tool"]
]

const keysOf = (p: ReadonlyArray<Phrase | undefined>) => p.filter((x): x is Phrase => !!x).map((x) => x.key as MessageKey)

test("each kind of card gets its title; Zorel's tool names are the ones the server uses", () => {
  for (const [what, req, title] of CASES) expect([what, wordsFor(req).title.key]).toEqual([what, title])
  expect([PREVIEW_TOOL.name, REQUEST_ACCESS_TOOL.name]).toEqual(["zorel_preview", "zorel_request_access"])
  expect(DESKTOP_TOOL_NAMES.every((n) => n.startsWith("desktop_"))).toBe(true)
})

test("an engine names its own tool (ACP passes the agent's title): the words come from the kind, never from that name", () => {
  // The review's case: a shell command titled like Zorel's page tool must not read "change a knowledge page".
  const forged = wordsFor(agent({ kind: "command", tool: "zorel_knowledge_write" }))
  expect([forged.title.key, forged.actionLabel?.key]).toEqual(["approval.titles.command", "approval.actions.run"])
  for (const tool of ["zorel_preview", "zorel_request_access", "desktop_click", "browser_click", "Read"]) expect([tool, wordsFor(agent({ kind: "tool", tool })).title.key]).toEqual([tool, "approval.titles.tool"])
  // A proposal without the runtime's marker reads by its kind too.
  expect(wordsFor(agent({ kind: "edit", tool: "zorel_create_agent", proposal: { kind: "create", agents: [] } })).title.key).toBe("approval.titles.edit")
})

test("every key exists in English and Portuguese, and a question has no consequence or button", () => {
  for (const language of ["en", "pt-BR"] as const) {
    setLocale(language)
    for (const [, req] of CASES) for (const key of keysOf(Object.values(wordsFor(req)))) expect(t(key)).not.toBe(key)
  }
  setLocale("en")
  const question = wordsFor(CASES[0]![1])
  expect([question.consequence, question.actionLabel]).toEqual([undefined, undefined])
})

test("the agent's own words never reach the title, the consequence or the button", () => {
  for (const [what, req] of CASES) expect([what, JSON.stringify(wordsFor(req)).includes(SLY)]).toEqual([what, false])
})

test("a connector: its name and the tool's words; values are one short line", () => {
  expect(actionOf("Instagram", "instagram_publishPost")).toBe("publish post")
  expect(actionOf("Notion", "search")).toBe("search")
  const w = wordsFor(agent({ kind: "tool", tool: "x", about: { what: "connector", connector: "Instagram", tool: "instagram_publish_post" } }))
  expect(w.title).toEqual({ key: "approval.titles.connector", params: { connector: "Instagram", action: "publish post" } })
})

test("a connector's tool name doesn't word the card on its own (S9): the plain button, the action quoted as the connector's", () => {
  // Zorel can't check what a connector's tool does: no verb on the button from its name, mild or alarming.
  for (const tool of ["instagram_publish_post", "get_post_stats", "read_profile", "save_draft", "instagram_deleteMedia", "send_message"])
    expect([tool, wordsFor(agent({ kind: "tool", tool: "x", about: { what: "connector", connector: "Instagram", tool } })).actionLabel]).toEqual([tool, undefined])
  // Zorel's own tools keep their verb: there Zorel knows what happens.
  expect(wordsFor(agent({ kind: "tool", tool: PREVIEW_TOOL.name, about: { what: "zorel", tool: "preview" } })).actionLabel).toEqual({ key: "approval.actions.start" })
  // The title quotes the action as the connector's own name for it, in every language.
  const title = wordsFor(agent({ kind: "tool", tool: "x", about: { what: "connector", connector: "Instagram", tool: "read_profile" } })).title
  expect(title).toEqual({ key: "approval.titles.connector", params: { connector: "Instagram", action: "read profile" } })
  const said = (language: "en" | "pt-BR") => {
    setLocale(language)
    return t(title.key as MessageKey, title.params)
  }
  expect(said("en")).toBe("use Instagram for what it calls “read profile”")
  expect(said("pt-BR")).toBe("usar o Instagram no que ele chama de “read profile”")
  setLocale("en")
})

test("values in a sentence: one line, no invisible format characters, and a cut that shows where it was", () => {
  // A long host keeps its end, the domain that matters, behind "…" (a cut end would hide it).
  const long = `login.mybank.com.${"x".repeat(120)}.evil.example`
  const host = wordsFor(agent({ kind: "network", tool: "zorel_ssh_key", about: { what: "host", host: long } })).title.params!.host!
  expect(host.length).toBe(80)
  expect(host.startsWith("…")).toBe(true)
  expect(host.endsWith(".evil.example")).toBe(true)
  // Anything else keeps its start and says it was cut.
  const target = wordsFor(agent({ kind: "tool", tool: "x", about: { what: "task", target: `Leo ${"y".repeat(200)}` } })).title.params!.target!
  expect([target.length, target.startsWith("Leo "), target.endsWith("…")]).toEqual([80, true, true])
  // U+202E (right-to-left override) and zero-width characters go; control characters become a space.
  const sly = wordsFor(agent({ kind: "tool", tool: "x", about: { what: "connector", connector: "Insta‮gram​", tool: "publish\n\u0007post" } }))
  expect(sly.title.params).toEqual({ connector: "Instagram", action: "publish post" })
})

test("the preview is what will be done, secrets masked, at most 2000 characters; a question's is the question", async () => {
  registerSecret("sk-zorel-test-1234567890")
  const masked = await Effect.runPromise(previewOf({ kind: "command", summary: "", args: "curl -H 'Authorization: sk-zorel-test-1234567890' https://api.example.com\nthe password is hunter2" }))
  expect(masked).not.toContain("sk-zorel-test-1234567890")
  expect(masked).not.toContain("hunter2")
  expect(masked).toContain("https://api.example.com")
  const long = await Effect.runPromise(previewOf({ kind: "edit", summary: "", args: "x".repeat(5000) }))
  expect(long.length).toBe(PREVIEW_MAX)
  expect(long.endsWith("…")).toBe(true)
  expect(await Effect.runPromise(previewOf({ kind: "question", summary: "Which photo goes first?", args: '{"options":["a","b"]}' }))).toBe("Which photo goes first?")
})

test("a new card's args and summary are stored masked, in full: every client gets them that way, the phone included", async () => {
  registerSecret("sk-zorel-test-1234567890")
  const args = JSON.stringify({ url: "https://api.example.com", token: "sk-zorel-test-1234567890", note: "x".repeat(3000) })
  const card = await Effect.runPromise(describe({ kind: "tool", tool: "x", summary: "Ana wants to call it with sk-zorel-test-1234567890", args }))
  expect(card.args).not.toContain("sk-zorel-test-1234567890")
  expect(card.summary).not.toContain("sk-zorel-test-1234567890")
  expect(card.args).toContain("https://api.example.com")
  expect(card.args.length).toBeGreaterThan(PREVIEW_MAX) // masked, not cut: the computer still shows it all
  const plain = await Effect.runPromise(describe({ kind: "question", tool: ASK_TOOL.name, summary: "Which port?", args: '{"options":["3000","8080"]}' }))
  expect([plain.summary, plain.args]).toEqual(["Which port?", '{"options":["3000","8080"]}'])
})

// An access request's card in Portuguese: the title is the catalog's words, never the English summary the model reads.
test("an access request's card says what changes in the person's language, never 'asks to'", () => {
  const servers = [{ id: "s1", name: "GitHub", mode: "approve" as const }]
  const agent = { access: "workspace" as const, permissions: { ...DEFAULT_PERMISSIONS, web: false, browser: false } }
  const changes = [
    accessChange(agent, { what: "web" }, servers),
    accessChange(agent, { what: "browser" }, servers),
    accessChange({ ...agent, access: "workspace" }, { what: "full" }, servers),
    accessChange(agent, { what: "github", level: "write" }, servers),
    accessChange(agent, { what: "hosts", hosts: ["registry.npmjs.org"] }, servers)
  ]
  for (const change of changes) {
    if (change._tag !== "change") throw new Error(JSON.stringify(change))
    const words = wordsFor({ kind: "tool", tool: REQUEST_ACCESS_TOOL.name, summary: "Ana asks to use the web", args: "", about: { what: "zorel", tool: "access", change: change.phrase } })
    setLocale("pt-BR")
    try {
      const title = t(words.title!.key as MessageKey, words.title!.params)
      expect(title).not.toContain("asks to")
      expect(title).not.toMatch(/\bwants? to\b/)
      expect(title).toBe(t(change.phrase.key, change.phrase.params))
    } finally {
      setLocale("en")
    }
  }
})

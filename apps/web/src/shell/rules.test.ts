import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import { approvalTitle, around, briefRows, contextLine, feedIn, holds, isAskMe, isQuestion, isYours, optionsOf, query, receiptTitle, requestBody, requestText, runBroke, searchesMessages, unreadDot, reviewItems } from "./rules"
import { approval as makeApproval, task as makeTask } from "./test-support"

setLocale("en")
const approval = (over: Record<string, unknown>) => makeApproval("ap", { summary: "", agentId: null, ...over })
const agent = (name: string) => ({ name })

test("a routine's Ask me step is not a question in words", () => {
  const words = approval({ kind: "question" })
  const askMe = approval({ kind: "question", runStepId: "s1" })
  expect([isQuestion(words), isAskMe(words)]).toEqual([true, false])
  expect([isQuestion(askMe), isAskMe(askMe)]).toEqual([false, true])
})

test("a proposal is worded from its data and other cards from the summary", () => {
  const one = approval({ tool: "zorel_create_agent", proposal: { kind: "create", agents: [agent("Rex")] } })
  expect(approvalTitle(one, "Ana")).toBe("Ana proposes a new agent: Rex")
  const team = approval({ tool: "zorel_create_agent", proposal: { kind: "create", agents: [agent("Rex"), agent("Bia")] } })
  expect(approvalTitle(team, "Ana")).toBe("Ana proposes a team of 2: Rex, Bia")
  expect(approvalTitle(approval({ summary: "Open the page" }), "Ana")).toBe("Open the page")
  expect(approvalTitle(approval({}), "Ana")).toBe("Ana wants to use browser")
})

test("a request the server worded is shown in the interface language with the agent leading", () => {
  const access = approval({ summary: "English", title: { key: "approval.titles.accessHosts", params: { sites: "registry.npmjs.org" } } })
  expect(approvalTitle(access, "Frontend")).toBe("Frontend wants to reach registry.npmjs.org")
})

test("a decided proposal reads as its short title", () => {
  expect(receiptTitle(approval({ tool: "zorel_create_agent", proposal: { kind: "create", agents: [agent("Rex")] } }))).toBe("New agent: Rex")
  expect(receiptTitle(approval({ tool: "zorel_update_agent", proposal: { kind: "update", name: "Rex" } }))).toBe("Changes to Rex")
  expect(receiptTitle(approval({ summary: "Read note" }))).toBe("Read note")
  expect(receiptTitle(approval({}))).toBe("browser")
})

test("the context line holds only what is known", () => {
  expect(contextLine("Plan", "Zorel", "2m")).toBe("Plan · Zorel · 2m")
  expect(contextLine("Plan", undefined, "2m")).toBe("Plan · 2m")
  expect(contextLine(undefined, "", "")).toBe("")
})

test("a question's options are the non-blank strings of its args", () => {
  expect(optionsOf({ args: '{"options":["Yes"," ","No",3]}' })).toEqual(["Yes", "No"])
  expect(optionsOf({ args: "not json" })).toEqual([])
  expect(optionsOf({ args: "{}" })).toEqual([])
})

test("one count: approvals and the tasks in Your turn", () => {
  const task = (outcome: string | null, closed: string | null = null) => makeTask("t", { outcome, closed })
  expect(isYours(task("done"))).toBe(true)
  expect(isYours(task("done", "done"))).toBe(false)
  const step = { routineId: "r", runId: "run", stepId: "s", nodeId: "a", at: 2 }
  const items = reviewItems([approval({ createdAt: 1 })], [step], [task("done"), task(null), task("blocked")])
  expect(items.map((item) => item.kind)).toEqual(["check", "card", "yours"])
})

test("the palette ignores case and spaces, and searches messages from two characters", () => {
  const q = query("  Plano  ")
  expect(q).toBe("plano")
  expect(holds("Plano de viagem", q) && !holds("Agenda", q) && holds("Agenda", "")).toBe(true)
  expect(searchesMessages(query(" a "))).toBe(false)
  expect(holds("Ateliê da Ana", query("atelie")) && holds("Atelie", query("Ateliê"))).toBe(true)
  expect(around("O Ateliê da Ana", query("atelie"))).toEqual(["O ", "Ateliê", " da Ana"])
  expect(searchesMessages("çã")).toBe(true)
})

const facts = (listsLoaded: boolean, waiting: number, working: number, brief: Parameters<typeof feedIn>[1]["brief"]) => ({ listsLoaded, waiting, working, brief })

test("loading shows every skeleton, never an empty state", () => {
  expect(feedIn("all", facts(false, 0, 0, { kind: "loading" }))).toEqual({
    kind: "sections",
    sections: [["needsYou", "loading"], ["working", "loading"], ["brief", "loading"]]
  })
})

test("with everything loaded and empty, Start here stands in; a project has no Start here", () => {
  expect(feedIn("all", facts(true, 0, 0, { kind: "rows", count: 0 }))).toEqual({ kind: "start" })
  expect(feedIn("project", facts(true, 0, 0, { kind: "rows", count: 3 }))).toEqual({ kind: "sections", sections: [] })
})

test("a section with nothing in it is not drawn, and a failed first brief says so", () => {
  expect(feedIn("all", facts(true, 2, 0, { kind: "failed" }))).toEqual({ kind: "sections", sections: [["needsYou", "rows"], ["brief", "failed"]] })
})

test("the brief counts a row per run, the quiet ones once and the next run", () => {
  expect(briefRows(1, 2, 3, true)).toBe(5)
  expect(briefRows(0, 0, 0, false)).toBe(0)
})

test("an unread run carries a dot until it is opened", () => {
  expect(unreadDot({ readAt: null, outcome: "needs" })).toBe("waiting")
  expect(unreadDot({ readAt: null, outcome: "found" })).toBe("muted")
  expect(unreadDot({ readAt: 5, outcome: "needs" })).toBeUndefined()
})

test("what a request does reads whole: a command as it is, an edit as its lines, a cut one as it came", () => {
  expect(requestText({ kind: "command", args: "git push", summary: "Run git push" })).toBe("git push")
  expect(requestText({ kind: "edit", args: JSON.stringify({ file_path: "/a.ts", old_string: "one", new_string: "two\nthree" }), summary: "Edit a.ts" })).toBe("/a.ts\n- one\n+ two\n+ three")
  expect(requestText({ kind: "edit", args: JSON.stringify({ file_path: "/b.ts", content: "new" }), summary: "Write b.ts" })).toBe("/b.ts\n+ new")
  expect(requestText({ kind: "edit", args: '{"file_path": "/a.ts", "ol\n\n[9 more characters not shown]', summary: "x" })).toContain("more characters not shown")
})

test("what a card shows is read by its shape: code, a change, fields, text, or nothing", () => {
  const body = (over: Record<string, unknown>) => requestBody({ kind: "tool", args: "", summary: "Do it", cwd: null, title: { key: "approval.titles.tool" }, ...over } as never)
  expect(body({ kind: "command", args: "git push" })).toEqual({ look: "code", text: "git push" })
  expect(body({ kind: "edit", args: JSON.stringify({ file_path: "/a.ts", old_string: "one", new_string: "two" }) })).toEqual({ look: "diff", text: "/a.ts\n- one\n+ two" })
  expect(body({ kind: "edit", args: JSON.stringify({ files: ["a.ts"], reason: null }) })).toEqual({ look: "fields", fields: [["files", '[\n  "a.ts"\n]'], ["reason", "null"]] })
  expect(body({ args: '{"to":"ana@example.com","body":"Hi\\nthere"}' })).toEqual({ look: "fields", fields: [["to", "ana@example.com"], ["body", "Hi\nthere"]] })
  expect(body({ args: '{"to":"ana\n[9 more characters not shown]' })).toMatchObject({ look: "text", text: expect.stringContaining("more characters") })
  expect(body({ args: "{}" })).toBeUndefined()
  expect(body({ title: undefined })).toBeUndefined()
})

test("a broken run is told in the interface's words, its details apart", () => {
  expect(runBroke("The run failed: Set a key")).toEqual({ how: "failed", detail: "Set a key" })
  expect(runBroke("The run was stopped")).toEqual({ how: "stopped", detail: "" })
  expect(runBroke("Sales went up")).toBeUndefined()
})

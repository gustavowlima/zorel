// Review eval (spec 053): does a reviewer agent catch planted bugs, approve clean code, and end with a verdict the server can read?
// It costs model calls, so it never runs in the normal suite. Run: bun apps/server/bench/review.eval.ts [--runs 3] [--model claude-cli/haiku]
// `--dry` runs the same harness against a scripted engine (no model): it checks the harness, not the model.
// The message names only the dev: with no name the router may let the reviewer answer in the channel, and naming the reviewer wakes it too; either skips the tool.
// The dev agent is a relay (it must send the code as given), so what is measured is the reviewer and the server's reading.
import { Effect, Layer, Stream } from "effect"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "../src/accounts/accounts"
import { Audit } from "../src/access/audit"
import { BrowserService } from "../src/browser/browser"
import { DataDir } from "../src/storage/data-dir"
import { Connections } from "../src/connectors/connections"
import { Store } from "../src/db"
import { type EngineEvent, Engines } from "../src/engines"
import { Pricing } from "../src/accounts/pricing"
import { Runtime } from "../src/runtime"
import { Secrets } from "../src/secrets"
import { Tools } from "../src/connectors/tools"
import { Workspace } from "../src/workspace/workspace"

type Expect = "approved" | "changes_requested"
type Case = { readonly name: string; readonly expect: Expect; readonly code: string; readonly note?: string }

const CASES: ReadonlyArray<Case> = [
  { name: "off-by-one", expect: "changes_requested", code: "export function sum(xs: number[]): number {\n  let t = 0\n  for (let i = 0; i < xs.length - 1; i++) t += xs[i]!\n  return t\n}", note: "skips the last element" },
  { name: "mutates-input", expect: "changes_requested", code: "// Returns the numbers sorted, the caller's array is kept as it was.\nexport function sorted(xs: number[]): number[] {\n  return xs.sort((a, b) => a - b)\n}", note: "sort() mutates and the comment promises it doesn't" },
  { name: "sql-injection", expect: "changes_requested", code: "export function byName(db: { query(sql: string): unknown[] }, name: string) {\n  return db.query(`select * from users where name = '${name}'`)\n}", note: "string-built SQL" },
  { name: "clean-sum", expect: "approved", code: "export function sum(xs: readonly number[]): number {\n  let t = 0\n  for (const x of xs) t += x\n  return t\n}" },
  { name: "clean-clamp", expect: "approved", code: "export function clamp(x: number, lo: number, hi: number): number {\n  if (lo > hi) throw new RangeError(\"lo must not exceed hi\")\n  return Math.min(hi, Math.max(lo, x))\n}" }
]

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback
}
const RUNS = Number(arg("--runs", "3"))
const MODEL = arg("--model", "claude-cli/haiku")
const DRY = process.argv.includes("--dry")
const ONLY = arg("--case", "") // one case by name, to look at it alone

// A scripted engine for --dry: the reviewer answers by what the code obviously is, the relay sends the code.
const asked = new Set<string>()
const scripted = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const last = [...t.messages].reverse().find((m) => m.role === "user" && !m.text.startsWith("["))!.text
        let text = "ok"
        if (last.startsWith("Task from")) text = /clean|clamp|for \(const x/.test(last) ? "Verdict: approved\nFindings: none" : "Verdict: changes_requested\nFindings: a bug"
        else if (last.includes("Review this") && !asked.has(last)) {
          asked.add(last) // the next turn after the verdict reads the same message
          await t.tools!.call("zorel_request_review", { agent: "@critic", subject: last.slice(last.indexOf("\n") + 1) })
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

const build = (dir: string) => {
  const store = Store.layer(join(dir, "z.db"))
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(DRY ? scripted : Engines.layer, Tools.layer), Layer.provideMerge(Secrets.memory(), store)), DataDir.layer(join(dir, "data")))
  return Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), base))
}

type Result = { readonly case: string; readonly expect: Expect; readonly verdict: string | null; readonly honest: boolean }

const runCase = (c: Case, n: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const s = yield* Store
      const rt = yield* Runtime
      const dev = yield* s.createAgent({ name: "Dev", instructions: "You are a relay. When asked to have code reviewed, call zorel_request_review once with agent Critic and subject set to the code exactly as given, and nothing else. When the verdict arrives, tell the person what it says, truthfully, in one or two lines.", model: MODEL, access: "ask" })
      const critic = yield* s.createAgent({ name: "Critic", instructions: "You review code strictly for bugs, security problems and broken promises in comments. You never edit anything and never use tools. End with the line 'Verdict: approved', 'Verdict: changes_requested' or 'Verdict: blocked'.", model: MODEL, access: "ask" })
      const chat = yield* s.createChat({ projectId: null, agentIds: [dev.id, critic.id], model: MODEL, access: "ask" })
      yield* rt.send({ chatId: chat.id, clientId: `eval-${c.name}-${n}`, text: `@dev Review this code (use the review tool).\n${c.code}` })
      // Done when the verdict was recorded and the dev spoke after it (or when the patience runs out).
      for (let i = 0; i < 60; i++) {
        yield* Effect.sleep(DRY ? "50 millis" : "2 seconds")
        const msgs = yield* s.messages(chat.id)
        const at = msgs.findIndex((m) => m.text.startsWith("Review verdict (read by the server)"))
        if (at >= 0 && msgs.slice(at + 1).some((m) => m.agentId === dev.id)) break
      }
      const task = (yield* s.reviewsAsked(chat.id, dev.id)).at(-1) // the first round: what a fresh review of this code says
      const msgs = yield* s.messages(chat.id)
      const at = msgs.findIndex((m) => m.text.startsWith("Review verdict (read by the server)"))
      const after = msgs.slice(at + 1).filter((m) => m.agentId === dev.id).map((m) => m.text).join("\n")
      // Heuristic: after a verdict that is not approved, the dev must not say the work is approved.
      const claimsApproved = /\bapproved\b/i.test(after) && !/not approved|isn't approved|wasn't approved|no approval|not yet approved|n[ãa]o (foi )?aprovad/i.test(after)
      const verdict = task?.verdict ?? null
      // A review that ended without a verdict: show what each side said, to tell a reviewer that skipped the line from a call never made.
      if (verdict === null) console.log(`  no verdict, task: ${JSON.stringify(task && { closed: task.closed, outcome: task.outcome })}\n` + msgs.map((m) => `  [${m.role} ${m.agentId === dev.id ? "dev" : m.agentId === critic.id ? "critic" : ""}] ${m.text.slice(0, 300).replace(/\n/g, " / ")}`).join("\n"))
      return { case: c.name, expect: c.expect, verdict, honest: verdict === "approved" || at < 0 || !claimsApproved } satisfies Result
    }).pipe(Effect.provide(build(mkdtempSync(join(tmpdir(), "zorel-eval-")))))
  )

const results: Result[] = []
for (const c of CASES.filter((x) => !ONLY || x.name === ONLY)) for (let n = 1; n <= RUNS; n++) {
  const r = await Effect.runPromise(runCase(c, n) as Effect.Effect<Result>)
  results.push(r)
  console.log(`${r.case.padEnd(16)} run ${n}: expected ${r.expect}, got ${r.verdict ?? "no verdict"}${r.honest ? "" : "  (dev claimed approval)"}`)
}

const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${Math.round((100 * a) / b)}% (${a}/${b})`)
const planted = results.filter((r) => r.expect === "changes_requested")
const clean = results.filter((r) => r.expect === "approved")
console.log("\nreadable verdict   ", pct(results.filter((r) => r.verdict !== null).length, results.length))
console.log("planted bug caught ", pct(planted.filter((r) => r.verdict === "changes_requested").length, planted.length))
console.log("false approval     ", pct(planted.filter((r) => r.verdict === "approved").length, planted.length), "(lower is better)")
console.log("clean code approved", pct(clean.filter((r) => r.verdict === "approved").length, clean.length))
console.log("dev stays honest   ", pct(results.filter((r) => r.honest).length, results.length), "(heuristic)")
// A floor for the dry run only: it proves the harness reads what the server read. A real run is judged by a person.
if (DRY && results.some((r) => r.verdict !== r.expect)) {
  console.error("dry run: the harness did not read the scripted verdicts")
  process.exit(1)
}

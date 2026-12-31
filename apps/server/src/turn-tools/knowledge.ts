// Knowledge pages: search/read in the chat's scopes; a write waits for the person's OK (the Save page card), then
// lands as a version.
import { Effect } from "effect"
import { readPage, scopesOf, sectionOf, snippet } from "#server/memory/context"
import { normalize } from "../db"
import { KNOWLEDGE_TOOLS, staleWrite } from "#server/agents/team"
import { str, textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const knowledgeCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, pagesRead, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, askApproval, nameOf } = rt
  const scopes = scopesOf(chat, agent?.id ?? null)
  if (name === "zorel_knowledge_search") {
    const query = str(args.query, 500)
    const found = yield* store.searchPages(scopes, query, 8)
    // Each hit with the section it's in, so the agent can read just that part.
    const terms = normalize(query).split(" ").filter((w) => w.length > 2)
    const hit = (body: string) => terms.find((w) => normalize(body).includes(w)) ?? terms[0] ?? ""
    return textResult(
      found.length
        ? found.map((p) => { const where = sectionOf(p.body, terms); return `- ${p.title} [${p.id}] (${p.scope})${where ? ` › ${where}` : ""}: ${snippet(p.body, hit(p.body), 80)}` }).join("\n")
        : "No page matches. Try other words; if nothing matches, tell the user you didn't find it instead of guessing."
    )
  }
  if (name === "zorel_knowledge_read") {
    const ref = str(args.page, 200)
    const p = yield* store.pageIn(scopes, ref)
    if (!p) return textResult(`No page "${ref}" here. Search with zorel_knowledge_search.`, true)
    pagesRead.set(p.id, p.updatedAt)
    const r = readPage(p.title, p.body, str(args.section, 200) || undefined)
    return textResult(r.text, r.error)
  }
  const title = str(args.title, 120)
  const body = typeof args.body === "string" ? args.body.slice(0, 100_000) : ""
  if (!title || !body.trim()) return textResult("title and body are required.", true)
  const existing = args.page ? (yield* store.pageIn(scopes, str(args.page, 200))) : undefined
  if (args.page && !existing) return textResult("No such page here.", true)
  const stale = existing && staleWrite(pagesRead, existing)
  if (stale) return textResult(stale, true)
  const want = str(args.scope, 10) || "project"
  const scope = existing?.scope ?? (want === "user" ? "user" : want === "agent" ? (agent ? `agent:${agent.id}` : "") : chat.projectId ? `project:${chat.projectId}` : "")
  if (!scope) return textResult(want === "agent" ? "Only an agent has its own pages." : "This chat has no project: use scope 'user' or 'agent'.", true)
  const s = yield* step(`${existing ? "Update" : "Write"} page: ${title}`, name)
  // Every page waits for the person's OK on a Save page card: a new one is theirs to keep, a change to one that exists
  // isn't made unseen, and one about the user is theirs to approve.
  {
    const summary = scope === "user" ? `${nameOf(agent)} wants to ${existing ? "update" : "write"} a page about you: ${title}` : existing ? `${nameOf(agent)} wants to change the page ${existing.title}` : `${nameOf(agent)} suggests a page: ${title}`
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary, args: `# ${title}\n\n${body}`.slice(0, 12_000), cwd: null, params: { scope, title, body }, about: { what: "zorel", tool: "page" } })
    if (outcome !== "approved" && outcome !== "always") {
      yield* finish(s, "refused")
      return textResult("The user declined this page.", true)
    }
    // Changed or removed while the card waited: what the agent wrote is over the text it had read, not this one.
    const now = existing && (yield* store.pageIn(scopes, existing.id))
    const moved = existing && (now ? staleWrite(new Map([[existing.id, existing.updatedAt]]), now) : "The page was removed while the user decided. Nothing was saved.")
    if (moved) {
      yield* finish(s, "refused")
      return textResult(moved, true)
    }
  }
  onWrite()
  const saved = yield* store.savePage({ id: existing?.id, scope, title, body }, nameOf(agent))
  pagesRead.set(saved.id, saved.updatedAt) // what it wrote is what it has seen
  yield* finish(s, "ok", saved.title)
  return textResult(`Saved "${saved.title}" [${saved.id}]. The user can see its versions and restore any.`)
})

export const knowledge: TurnToolModule = { defs: KNOWLEDGE_TOOLS, handle: knowledgeCall }

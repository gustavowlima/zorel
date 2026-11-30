// Knowledge pages: search/read in the chat's scopes; write to project/agent scope as a version, or, about the
// user, only on the person's OK.
import { readPage, scopesOf, sectionOf, snippet } from "../context.ts"
import { normalize } from "../db.ts"
import { KNOWLEDGE_TOOLS, staleWrite } from "../team.ts"
import { str, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const knowledgeCall = async ({ rt, chat, row, agent, pagesRead, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) => {
  const { store, run, askApproval, nameOf } = rt
  const scopes = scopesOf(chat, agent?.id ?? null)
  if (name === "zorel_knowledge_search") {
    const query = str(args.query, 500)
    const found = await run(store.searchPages(scopes, query, 8))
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
    const p = await run(store.pageIn(scopes, ref))
    if (!p) return textResult(`No page "${ref}" here. Search with zorel_knowledge_search.`, true)
    pagesRead.set(p.id, p.updatedAt)
    const r = readPage(p.title, p.body, str(args.section, 200) || undefined)
    return textResult(r.text, r.error)
  }
  const title = str(args.title, 120)
  const body = typeof args.body === "string" ? args.body.slice(0, 100_000) : ""
  if (!title || !body.trim()) return textResult("title and body are required.", true)
  const existing = args.page ? await run(store.pageIn(scopes, str(args.page, 200))) : undefined
  if (args.page && !existing) return textResult("No such page here.", true)
  const stale = existing && staleWrite(pagesRead, existing)
  if (stale) return textResult(stale, true)
  const want = str(args.scope, 10) || "project"
  const scope = existing?.scope ?? (want === "user" ? "user" : want === "agent" ? (agent ? `agent:${agent.id}` : "") : chat.projectId ? `project:${chat.projectId}` : "")
  if (!scope) return textResult(want === "agent" ? "Only an agent has its own pages." : "This chat has no project: use scope 'user' or 'agent'.", true)
  const s = await step(`${existing ? "Update" : "Write"} page: ${title}`, name)
  // A page about the user, or a change to one that exists (someone wrote it; an agent doesn't overwrite it
  // unseen), waits for the user's OK. A new project or agent page goes in at once, as a version.
  if (scope === "user" || existing) {
    const summary = scope === "user" ? `${nameOf(agent)} wants to ${existing ? "update" : "write"} a page about you: ${title}` : `${nameOf(agent)} wants to change the page ${existing!.title}`
    const outcome = await run(askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary, args: `# ${title}\n\n${body}`.slice(0, 12_000), cwd: null, about: { what: "zorel", tool: "page" } }))
    if (outcome !== "approved" && outcome !== "always") {
      await finish(s, "refused")
      return textResult("The user declined this page.", true)
    }
  }
  onWrite()
  const saved = await run(store.savePage({ id: existing?.id, scope, title, body }, nameOf(agent)))
  pagesRead.set(saved.id, saved.updatedAt) // what it wrote is what it has seen
  await finish(s, "ok", saved.title)
  return textResult(`Saved "${saved.title}" [${saved.id}]. The user can see its versions and restore any.`)
}

export const knowledge: TurnToolModule = { defs: KNOWLEDGE_TOOLS, handle: knowledgeCall }

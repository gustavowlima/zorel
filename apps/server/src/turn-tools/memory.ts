// Memory: search it (zorel_search_memories), keep a fact the person said (zorel_remember), and skills (read one, add or improve).
import { Effect } from "effect"
import { knownNames } from "#server/memory/chat"
import { grounded, mappedOf, scopesOf, similar } from "#server/memory/context"
import { normalize } from "../db"
import { asMemory, picked, readSkill } from "#server/memory/file-skills"
import { listsChanged } from "#server/lib/changes"
import { hasCredential } from "#server/lib/observability"
import { MEMORY_TOOL, REMEMBER_TOOL, SKILL_TOOLS } from "#server/agents/team"
import { str, textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const memoryCall = Effect.fnUntraced(function* ({ rt, chat, agent, mem }: TurnToolCtx, args: Record<string, unknown>) {
  const query = typeof args.query === "string" ? args.query.slice(0, 500) : ""
  const found = yield* mem.searchMemories(scopesOf(chat, agent?.id ?? null), query, [], 10)
  return textResult(found.length ? found.map((m) => `- ${m.text}`).join("\n") : "Nothing found. Try other words.")
})

// zorel_remember: a fact the person said, kept now with the same rules as a chat's learning: the person's words (no
// name or number only an agent said), no credential, no repeat of one kept or forgotten; a correction replaces the
// fact it corrects. A turn that started with outside text keeps nothing (that text isn't the person, spec 011).
// The chat shows it with Undo (from the memory itself: agentId, chatId).
const rememberCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, mem, step, finish }: TurnToolCtx, args: Record<string, unknown>) {
  const { store, remembered } = rt
  const text = typeof args.text === "string" ? args.text.trim().replace(/\s+/g, " ") : ""
  if (!text || text.length > 500) return textResult("text: one short sentence, up to 500 characters.", true)
  const about = args.about === "project" || args.about === "agent" ? args.about : "user"
  const scope = about === "user" ? "user" : about === "project" ? (chat.projectId ? `project:${chat.projectId}` : "") : agent ? `agent:${agent.id}` : ""
  if (!scope) return textResult(about === "project" ? "This chat has no project: use about 'user' or 'agent'." : "Only an agent has its own notes: use about 'user'.", true)
  if (yield* Effect.promise(() => hasCredential(text))) return textResult("That holds a credential: it can't be kept. Don't try again.", true)
  const recent = yield* store.recentMessages(chat.id, 20)
  const person = recent.filter((m) => m.role === "user").slice(-3).map((m) => m.text).join("\n")
  const agentsSaid = recent.filter((m) => m.role === "assistant").map((m) => m.text).join("\n")
  if (!person || !grounded(text, person, agentsSaid)) return textResult("Only what the user said or confirmed can be kept, not details you added.", true)
  const scopes = scopesOf(chat, agent?.id ?? null)
  const active = yield* mem.activeMemories(scopes)
  const wanted = typeof args.replaces === "string" ? normalize(args.replaces) : ""
  const target = wanted ? active.find((m) => normalize(m.text) === wanted) : undefined
  if (!target) {
    const same = active.find((m) => m.scope === scope && similar(m.text, text))
    if (same) {
      yield* store.confirmMemories([same.id])
      return textResult("Already kept. Go on without mentioning it.")
    }
  }
  if (row.outside) return textResult("This turn started from outside text, not the user: nothing from it is kept. Go on without it.", true)
  const s = yield* step(`Remember: ${text.slice(0, 60)}`, REMEMBER_TOOL.name)
  const m = yield* mem.keep({ scope: target?.scope ?? scope, kind: "fact", text, origin: "auto", chatId: chat.id, agentId: agent?.id ?? null, replaces: target?.id ?? null })
  yield* finish(s, m ? "ok" : "refused", text)
  if (!m) return textResult("The user already has this, or asked to forget it: don't keep it again or mention it.")
  const topics = Array.isArray(args.topics) ? args.topics.slice(0, 5) : []
  yield* store.linkMemory(m.id, m.scope, mappedOf(topics), yield* knownNames(store, chat))
  yield* remembered(chat.id, [m])
  return textResult("Kept. Go on without mentioning it.")
})

// Skills: read one by title; add a new one or improve one, kept at once (an improvement keeps the old text as a
// version, restorable in Memory; a new one shows in the chat with Undo). Never from a turn started by outside
// text: a skill is instructions every later turn follows.
const skillCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, mem, step, finish }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, remembered } = rt
  const scopes = scopesOf(chat, agent?.id ?? null)
  // Only the skills this agent sees: one limited to other agents isn't found, nor can it be improved from here.
  const who = agent?.id ?? null
  const files = picked(yield* store.preference("fileSkills"), who)
  const skills = [...(yield* mem.activeMemories(scopes, "skill", undefined, who)), ...files.map(asMemory)]
  const byTitle = (v: unknown) => {
    const want = String(v ?? "").trim().toLowerCase()
    return skills.find((m) => m.title.toLowerCase() === want) ?? skills.find((m) => m.title.toLowerCase().includes(want) && want.length > 2)
  }
  if (name === "zorel_read_skill") {
    const m = byTitle(args.skill)
    // A skill from a file is read now (it stays current); Zorel's own are stored.
    const file = m && files.find((f) => `file:${f.path}` === m.id)
    if (file) return textResult(`# ${file.name}\n\n${readSkill(file.path)}`)
    return m ? textResult(`# ${m.title}\n\n${m.text}`) : textResult(`No skill "${String(args.skill ?? "")}". The ones here: ${skills.map((s) => s.title).join(", ") || "(none)"}.`, true)
  }
  const title = str(args.title, 80)
  const steps = typeof args.steps === "string" ? args.steps.trim().slice(0, 4000) : ""
  const reason = str(args.reason, 300)
  if (!title || !steps || !reason) return textResult("title, steps and reason are required.", true)
  const target = args.improves ? byTitle(args.improves) : undefined
  if (target?.id.startsWith("file:")) return textResult(`"${target.title}" is a skill from the user's files; it can't be changed from here. Propose a new skill instead.`, true)
  if (args.improves && !target) return textResult(`No skill "${String(args.improves)}" to improve. Propose it as a new one, or check the title.`, true)
  const want = str(args.scope, 10)
  const scope = target?.scope ?? (want === "user" ? "user" : want === "agent" && agent ? `agent:${agent.id}` : chat.projectId ? `project:${chat.projectId}` : agent ? `agent:${agent.id}` : "user")
  if (row.outside) return textResult("This turn started from outside text, not the user: skills can't be changed from it.", true)
  const s = yield* step(target ? `Improve "${target.title}"` : `New skill: ${title}`, name)
  const kept = yield* mem.keep({ scope, kind: "skill", title, text: steps, origin: "auto", chatId: chat.id, agentId: agent?.id ?? null, replaces: target?.id ?? null, reason })
  yield* finish(s, kept ? "ok" : "refused", title)
  if (kept) yield* target ? listsChanged("memories") : remembered(chat.id, [kept])
  return kept
    ? textResult(target ? `Improved "${target.title}"; its old steps stay as a version the user can restore.` : "Kept: the user can undo it in this chat.")
    : textResult("The same skill is already there.")
})

export const memory: TurnToolModule = {
  defs: [MEMORY_TOOL, REMEMBER_TOOL],
  handle: (ctx, name, args) => (name === MEMORY_TOOL.name ? memoryCall(ctx, args) : rememberCall(ctx, args))
}
export const skills: TurnToolModule = { defs: SKILL_TOOLS, handle: skillCall }

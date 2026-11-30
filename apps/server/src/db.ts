// Local database: SQLite via Drizzle over Effect's SqliteClient (D9). Every method returns an Effect;
// a database error is a defect (Effect.orDie): the caller can do nothing but fail the request.
import { SqliteClient } from "@effect/sql-sqlite-bun"
import { type Access, type Agent, type AgentPermissions, type AgentTeam, type AgentWorktree, type AccountUsage, DEFAULT_PERMISSIONS, type Attachment, type Chat, type Effort, type FailoverTarget, type FileChange, type FlowGraph, type McpServer, type Memory, type Message, PREVIEW_CHARS, type Project, type RoutineDelivery, type RoutineRunIn, type RoutineTell, type RoutineWatch, type Step, type Switch } from "@zorel/contracts"
import type { Approval, ApprovalOutcome, Turn, WorkStep } from "@zorel/contracts/events"
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm"
import * as Drizzle from "drizzle-orm/effect-sqlite-bun"
import { LOCAL_ACTOR } from "./access.ts"
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { Context, Effect, Layer, Semaphore } from "effect"
import { migrationsDir, prepare } from "./migrate.ts"
import type { EntityType, Mapped } from "./context.ts"
import { fileTitle, hashOf, markdownFiles, pageText, parsePageText, readText, removeFile, slugOf, titleOfFile, writeAtomic } from "./page-files.ts"
import { modelCalls, projectMembers, type AgentProfile, type ApprovalWords, agents, agentTeamMembers, agentTeams, agentVersions, entities, entityLinks, memoryEntities, memoryVersions, relations, pages, pageVersions, routineRuns, routineRunSteps, routineVersions, routines, approvals, attachments, auditEvents, chatMembers, chatPeople, chats, devices, mcpServers, memories, messages, preferences, projects, providerAccounts, signals, steps, suggestions, turns, tasks } from "./schema.ts"

// The part of an agent a version keeps (everything but its id, project and creation time).
export const profileOf = (a: Agent): AgentProfile => ({
  name: a.name, title: a.title, description: a.description, instructions: a.instructions, model: a.model,
  accountId: a.accountId, effort: a.effort, failover: a.failover, access: a.access, permissions: a.permissions, memory: a.memory, knowledge: a.knowledge
})

// "Prefere PRs pequenos." and "prefere prs pequenos" are the same memory.
export const normalize = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
// "Copywriter Sênior" → "copywriter-senior": what `@` calls an agent or a team by.
export const handleFromName = (name: string) => normalize(name).replace(/ /g, "-")

// The same fact said with other small words: normalized words in order, without articles and possessives, without a
// leading subject ("The user uses…" is "Uses…"), and a final -s off words of 4+ letters ("Fridays", "runs"). Order,
// numbers and negations stay, so "TypeScript over JavaScript", "port 8081" and "never deploys" keep their own key.
const SMALL_WORDS = new Set("the a an their his her my its o os as um uma meu minha seu sua".split(" "))
const SUBJECTS = new Set(["user", "person", "pessoa", "usuario"])
export const canonical = (t: string) => {
  const w = normalize(t).split(" ").filter((x) => x && !SMALL_WORDS.has(x))
  return (SUBJECTS.has(w[0] ?? "") ? w.slice(1) : w).map((x) => (x.length >= 4 && x.endsWith("s") ? x.slice(0, -1) : x)).join(" ")
}

// Words too common to find anything (English and Portuguese, after normalize): matching them ranks noise.
export const STOPWORDS = new Set(
  "the and you for with that this are was were not but have has had what from can your our they them then than there here will would should could about into just also its ".concat(
    "que para com uma por mais nao isso esse essa este esta ele ela eles elas dos das nos nas foi ser tem como mas seu sua meu minha voce aqui ali pra pelo pela sobre quando onde"
  ).split(" ")
)
// Two spellings of one name: one holds the other whole ("vercel" in "vercel com"), or their letter pairs mostly match
// (Dice ≥ 0.8: "versel" / "vercel"). Short names must match exactly.
export function sameName(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (short.length < 4) return false
  if (` ${long} `.includes(` ${short} `)) return true
  return dice(a, b) >= 0.8
}
const dice = (a: string, b: string) => {
  const pairs = (t: string) => new Set(Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2)))
  const x = pairs(a)
  const y = pairs(b)
  return (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size || 1)
}
// Two points of one map that are the same thing, for the sleep to merge: one was given the other's name, or a plural
// ("deploys" / "deploy"). Never a close spelling: "react" / "preact" and "python 2" / "python 3" look alike and aren't,
// and a merge can't be undone. Stricter than sameName: "memory" and "memory map" stay two.
export function twins(a: { normalized: string; aliases: ReadonlyArray<string> }, b: { normalized: string; aliases: ReadonlyArray<string> }): boolean {
  const [x, y] = [a.normalized, b.normalized]
  if (a.aliases.includes(y) || b.aliases.includes(x)) return true
  return x.replace(/s$/, "") === y.replace(/s$/, "") && Math.min(x.length, y.length) >= 4
}

// An FTS5 query from free text: each word of 3+ letters that isn't a stopword, as a prefix, any of them.
export const ftsQuery = (text: string) =>
  normalize(text)
    .split(" ")
    .filter((t) => t.length > 2 && !STOPWORDS.has(t))
    .map((t) => `"${t}"*`)
    .join(" OR ")

// Monotonic clock: two messages in the same ms still stay ordered (the summary cuts by `at`).
let last = 0
const now = () => (last = Math.max(Date.now(), last + 1))

type Row = Record<string, any>
const toMessage = (r: typeof messages.$inferSelect, files: ReadonlyArray<Attachment> = []): Message => ({ ...r, steps: JSON.parse(r.steps), attachments: files })
type AttachmentRow = typeof attachments.$inferSelect
const toMcpServer = (r: typeof mcpServers.$inferSelect): McpServer => ({ ...r, args: JSON.parse(r.args), envKeys: JSON.parse(r.envKeys) })
const toMemory = (r: typeof memories.$inferSelect): Memory => {
  const { normalized: _, owner: _o, audience: _a, keywords: _k, ...m } = r
  return m
}
// A skill an agent sees: its own (agent scope), one for everyone (no agents listed) or one listing it. `forAgent`
// null is no agent at all (a solo chat): only the ones for everyone.
const seenBy = (forAgent: string | null) =>
  forAgent
    ? sql`(${memories.scope} LIKE 'agent:%' OR ${memories.agents} = '[]' OR EXISTS (SELECT 1 FROM json_each(${memories.agents}) WHERE value = ${forAgent}))`
    : sql`(${memories.scope} LIKE 'agent:%' OR ${memories.agents} = '[]')`
// Raw row (hand-written SQL, snake_case columns) from the FTS search.
const memoryRow = (r: Row): Memory => ({
  id: r.id, scope: r.scope, kind: r.kind, title: r.title, text: r.text, state: r.state, origin: r.origin, chatId: r.chat_id, agentId: r.agent_id ?? null,
  essential: !!r.essential, agents: JSON.parse(r.agents ?? "[]"), createdAt: r.created_at, confirmedAt: r.confirmed_at
})
// Memories in these scopes that this owner may hear: about the person (user scope), only their own.
const heard = (scopes: ReadonlyArray<string>, owner: string) =>
  and(inArray(memories.scope, [...scopes]), or(ne(memories.scope, "user"), eq(memories.owner, owner)))
const toTurn = (r: typeof turns.$inferSelect): Turn => ({
  id: r.id, chatId: r.chatId, agentId: r.agentId, model: r.model, accountId: r.accountId, clientId: r.clientId, state: r.state,
  startedAt: r.startedAt, endedAt: r.endedAt, firstTokenAt: r.firstTokenAt, error: r.error,
  usage: { inputTokens: r.inputTokens, outputTokens: r.outputTokens, cachedTokens: r.cachedTokens }
})
// A step's line is absent when unknown (the contract's optional field), not null.
const toStep = ({ line, ...r }: typeof steps.$inferSelect): WorkStep => ({ ...r, files: JSON.parse(r.files), changes: JSON.parse(r.changes), ...(line !== null && { line }) })
const toApproval = (r: typeof approvals.$inferSelect): Approval => ({
  id: r.id, chatId: r.chatId, turnId: r.turnId, runStepId: r.runStepId, stepId: r.stepId, agentId: r.agentId, kind: r.kind, tool: r.tool,
  summary: r.summary, args: r.args, cwd: r.cwd, alwaysKey: r.alwaysKey, proposal: r.proposal ?? null, createdAt: r.createdAt, expiresAt: r.expiresAt,
  ...(r.words && { title: r.words.title, ...(r.words.consequence && { consequence: r.words.consequence }), ...(r.words.actionLabel && { actionLabel: r.words.actionLabel }) }),
  ...(r.preview !== null && { preview: r.preview }),
  ...(r.outcome === "expired" && r.decidedAt !== null && { outcome: "expired" as const, decidedAt: r.decidedAt })
})
// What a new card carries besides the contract's fields: the plain words, stored together.
export type NewApproval = Omit<Approval, "id" | "createdAt" | "title" | "consequence" | "actionLabel" | "preview" | "outcome" | "decidedAt"> & {
  readonly words?: ApprovalWords | undefined
  readonly preview?: string | undefined
}
export type TurnRow = typeof turns.$inferSelect
export type RunRow = typeof routineRuns.$inferSelect
export type RoutineRow = typeof routines.$inferSelect
export type StepRow = typeof routineRunSteps.$inferSelect
type RoutineSettings = { onDayStart: boolean; lookFirst: boolean; delivery: RoutineDelivery; tell: RoutineTell; urgent: boolean; runIn: RoutineRunIn; runChatId: string | null }
const ROUTINE_DEFAULTS: RoutineSettings = { onDayStart: false, lookFirst: false, delivery: { channels: ["notify"] }, tell: "something", urgent: false, runIn: "own", runChatId: null }
export type AccountRow = typeof providerAccounts.$inferSelect
const defined = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

const makeDb = Drizzle.makeWithDefaults()
type Db = Effect.Success<typeof makeDb>

// A task row as the API returns it: its project and the title of the chat it came from.
const taskView = (r: { task: typeof tasks.$inferSelect; projectId: string | null; chatTitle: string }) => ({ ...r.task, projectId: r.projectId, chatTitle: r.chatTitle })

export const repository = (db: Db, pagesDir?: string) => {
  const first = <A>(rows: ReadonlyArray<A>) => rows[0]
  const REF_QUERIES: Record<RefKind, (id: string) => Effect.Effect<ReadonlyArray<Ref>, unknown>> = {
    turns: (id) => db.select({ chatId: turns.chatId }).from(turns).where(eq(turns.id, id)),
    approvals: (id) => db.select({ chatId: approvals.chatId }).from(approvals).where(eq(approvals.id, id)),
    routines: (id) => db.select({ chatId: routines.chatId }).from(routines).where(eq(routines.id, id)),
    memories: (id) => db.select({ scope: memories.scope, owner: memories.owner }).from(memories).where(eq(memories.id, id)),
    pages: (id) => db.select({ scope: pages.scope }).from(pages).where(eq(pages.id, id)),
    agents: (id) => db.select({ projectId: agents.projectId }).from(agents).where(eq(agents.id, id)),
    tasks: (id) => db.select({ chatId: tasks.chatId }).from(tasks).where(eq(tasks.id, id))
  }

  // ---------- knowledge pages as files (page-files.ts) ----------
  // With a folder, every page is also its Markdown file, written through here (the file is the truth; the row
  // indexes it). Without one (tests in memory), only rows.
  type PageRow = typeof pages.$inferSelect
  const pageLock = Semaphore.makeUnsafe(1) // writes and the sync of outside edits, one at a time
  const pathOf = (file: string) => join(pagesDir!, ...file.split("/"))
  const nameOf = (scope: string) =>
    Effect.gen(function* () {
      const [kind, id = ""] = scope.split(":")
      if (kind === "project") return (yield* db.select({ name: projects.name }).from(projects).where(eq(projects.id, id)))[0]?.name
      if (kind === "agent") return (yield* db.select({ name: agents.name }).from(agents).where(eq(agents.id, id)))[0]?.name
      return undefined
    })
  // you/, projects/<name>/, agents/<name>/; a folder another scope already uses gets the id too.
  const folderOf = (scope: string) =>
    Effect.gen(function* () {
      if (scope === "user") return "you"
      const [kind, id = ""] = scope.split(":")
      const base = `${kind === "project" ? "projects" : "agents"}/${slugOf((yield* nameOf(scope)) ?? id)}`
      const taken = yield* db.select({ id: pages.id }).from(pages).where(and(sql`${pages.file} like ${`${base}/%`}`, ne(pages.scope, scope))).limit(1)
      return taken.length ? `${base}-${id.slice(0, 6)}` : base
    })
  const fileTaken = (file: string, id: string) =>
    Effect.map(db.select({ id: pages.id }).from(pages).where(and(eq(pages.file, file), ne(pages.id, id))).limit(1), (r) => r.length > 0 || existsSync(pathOf(file)))
  // Writes the row's file (renamed when the title changed; "Title (2).md" when the name is taken) and records it.
  const writePageFile = (row: PageRow) =>
    Effect.gen(function* () {
      if (!pagesDir) return row
      const folder = row.file ? row.file.slice(0, row.file.lastIndexOf("/")) : yield* folderOf(row.scope)
      const name = fileTitle(row.title)
      let file = `${folder}/${name}.md`
      for (let i = 2; file !== row.file && (yield* fileTaken(file, row.id)); i++) file = `${folder}/${name} (${i}).md`
      const text = pageText({ id: row.id, scope: row.scope, title: row.title, pinned: row.pinned, body: row.body })
      writeAtomic(pathOf(file), text)
      if (row.file && row.file !== file) removeFile(pathOf(row.file))
      const hash = hashOf(text)
      yield* db.update(pages).set({ file, hash }).where(eq(pages.id, row.id))
      return { ...row, file, hash }
    })
  const removePageFiles = (rows: ReadonlyArray<{ file: string | null }>) =>
    Effect.sync(() => {
      if (pagesDir) for (const r of rows) if (r.file) removeFile(pathOf(r.file))
    })
  const addPageVersion = (pageId: string, title: string, body: string, by: string, at: number) =>
    Effect.gen(function* () {
      const [{ n = 0 } = {}] = yield* db.select({ n: sql<number>`coalesce(max(${pageVersions.n}), 0)` }).from(pageVersions).where(eq(pageVersions.pageId, pageId))
      yield* db.insert(pageVersions).values({ id: crypto.randomUUID(), pageId, n: n + 1, title, body, by, at })
    })
  // An entity of the scope by its name or an alias, else by a close spelling (trigrams: "vercel.com", "Versel").
  const findEntity = (scope: string, norm: string) =>
    Effect.gen(function* () {
      const exact = yield* db.all<{ id: string; normalized: string; aliases: string }>(
        sql`SELECT id, normalized, aliases FROM entities WHERE scope = ${scope} AND (normalized = ${norm} OR EXISTS (SELECT 1 FROM json_each(aliases) WHERE value = ${norm})) LIMIT 1`
      )
      // Candidates share a word of 3+ letters (trigrams need 3); sameName decides.
      const words = norm.split(" ").filter((w) => w.length >= 3)
      const near =
        exact[0] ??
        (words.length
          ? (yield* db.all<{ id: string; normalized: string; aliases: string }>(
              sql`SELECT e.id, e.normalized, e.aliases FROM entity_index JOIN entities e ON e.id = entity_index.id
                  WHERE entity_index MATCH ${words.map((w) => `"${w}"`).join(" OR ")} AND e.scope = ${scope} LIMIT 10`
            )).find((e) => sameName(e.normalized, norm) || (JSON.parse(e.aliases) as string[]).some((a) => sameName(a, norm)))
          : undefined)
      return near && { id: near.id, normalized: near.normalized, aliases: JSON.parse(near.aliases) as string[] }
    })

  // The scope of a file that came from outside: its front matter's (if it names one that exists), else its folder's.
  const scopeOfFile = (file: string, said: string | undefined, rows: ReadonlyArray<PageRow>) =>
    Effect.gen(function* () {
      const exists = (scope: string) =>
        Effect.gen(function* () {
          if (scope === "user") return true
          const [kind, id = ""] = scope.split(":")
          const table = kind === "project" ? projects : kind === "agent" ? agents : undefined
          return !!table && (yield* db.select({ id: table.id }).from(table).where(eq(table.id, id))).length > 0
        })
      if (said && (yield* exists(said))) return said
      const folder = file.slice(0, file.lastIndexOf("/"))
      if (folder === "you") return "user"
      const sibling = rows.find((r) => r.file?.startsWith(`${folder}/`))
      if (sibling) return sibling.scope
      const [kind, slug] = folder.split("/")
      if (kind === "projects") return (yield* db.select({ id: projects.id, name: projects.name }).from(projects)).filter((p) => slugOf(p.name) === slug).map((p) => `project:${p.id}`)[0]
      if (kind === "agents") return (yield* db.select({ id: agents.id, name: agents.name }).from(agents)).filter((a) => slugOf(a.name) === slug).map((a) => `agent:${a.id}`)[0]
      return undefined
    })

  // Members in order (the first is the leader), and the last message as a one-line preview.
  const withMembers = (rows: ReadonlyArray<typeof chats.$inferSelect>) =>
    Effect.gen(function* () {
      if (!rows.length) return [] as Chat[]
      const ids = rows.map((c) => c.id)
      const ms = yield* db.select().from(chatMembers).where(inArray(chatMembers.chatId, ids)).orderBy(asc(chatMembers.position))
      const people = yield* db.select().from(chatPeople).where(inArray(chatPeople.chatId, ids)).orderBy(asc(chatPeople.joinedAt))
      const last = yield* db
        .select({ chatId: messages.chatId, text: messages.text, at: messages.at, role: messages.role, agentId: messages.agentId })
        .from(messages)
        .where(and(inArray(messages.chatId, ids), sql`${messages.at} = (select max(m2.at) from messages m2 where m2.chat_id = ${messages.chatId})`))
      return rows.map(({ hidden: _hidden, taskOf: _taskOf, taskBy: _taskBy, ...c }): Chat => {
        const l = last.find((m) => m.chatId === c.id)
        return {
          ...c,
          agentIds: ms.filter((m) => m.chatId === c.id).map((m) => m.agentId),
          people: people.filter((p) => p.chatId === c.id).map((p) => ({ personId: p.personId, role: p.role })),
          preview: l ? l.text.replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS) || null : null,
          // Who wrote the preview ("Ana: …"): the agent of a reply; null for the person's own message or none.
          previewAgentId: l?.role === "assistant" ? (l.agentId ?? null) : null,
          lastAt: l?.at ?? null
        }
      })
    })
  const chat = (id: string) => Effect.orDie(db.select().from(chats).where(eq(chats.id, id)).pipe(Effect.flatMap(withMembers), Effect.map(first)))
  const setMembers = (tx: Pick<Db, "delete" | "insert">, chatId: string, agentIds: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      yield* tx.delete(chatMembers).where(eq(chatMembers.chatId, chatId))
      const unique = [...new Set(agentIds)]
      if (unique.length) yield* tx.insert(chatMembers).values(unique.map((agentId, position) => ({ chatId, agentId, position })))
    })
  // Spec 030: a channel's people. With anyone besides its creator it is shared; with nobody else, private (the
  // visibility is derived here, never sent). The creator stays an owner whatever the list says.
  const setPeople = (tx: Pick<Db, "delete" | "insert" | "update">, chatId: string, creator: string | null, people: ReadonlyArray<{ personId: string; role: "owner" | "member" }>) =>
    Effect.gen(function* () {
      const list = new Map(people.map((p) => [p.personId, p.role]))
      if (creator) list.set(creator, "owner")
      const shared = [...list.keys()].some((id) => id !== creator)
      const at = now()
      yield* tx.delete(chatPeople).where(eq(chatPeople.chatId, chatId))
      if (shared) yield* tx.insert(chatPeople).values([...list].map(([personId, role]) => ({ chatId, personId, role, joinedAt: at })))
      yield* tx.update(chats).set({ visibility: shared ? "shared" : "private" }).where(eq(chats.id, chatId))
    })
  const setTeamMembers = (tx: Pick<Db, "delete" | "insert">, teamId: string, agentIds: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      yield* tx.delete(agentTeamMembers).where(eq(agentTeamMembers.teamId, teamId))
      const unique = [...new Set(agentIds)]
      if (unique.length) yield* tx.insert(agentTeamMembers).values(unique.map((agentId, position) => ({ teamId, agentId, position })))
    })
  // Messages with their attachments (one extra query per page of messages).
  const withFiles = <E>(q: Effect.Effect<ReadonlyArray<typeof messages.$inferSelect>, E>) =>
    Effect.orDie(
      Effect.gen(function* () {
        const rows = yield* q
        const files = rows.length ? yield* db.select().from(attachments).where(inArray(attachments.messageId, rows.map((r) => r.id))).orderBy(asc(attachments.createdAt)) : []
        return rows.map((r) => toMessage(r, files.filter((f) => f.messageId === r.id).map(({ id, name, mime, size }) => ({ id, name, mime, size }))))
      })
    )
  const memory = (id: string) => Effect.orDie(db.select().from(memories).where(eq(memories.id, id)).pipe(Effect.map((r) => (r[0] ? toMemory(r[0]) : undefined))))
  const mcpServer = (id: string) => Effect.orDie(db.select().from(mcpServers).where(eq(mcpServers.id, id)).pipe(Effect.map((r) => (r[0] ? toMcpServer(r[0]) : undefined))))
  const project = (id: string) => Effect.orDie(db.select().from(projects).where(eq(projects.id, id)).pipe(Effect.map(first)))
  const agent = (id: string) => Effect.orDie(db.select().from(agents).where(eq(agents.id, id)).pipe(Effect.map(first)))
  const addVersion = (a: Agent, by: string) =>
    Effect.gen(function* () {
      const [{ n = 0 } = {}] = yield* db.select({ n: sql<number>`coalesce(max(${agentVersions.n}), 0)` }).from(agentVersions).where(eq(agentVersions.agentId, a.id))
      yield* db.insert(agentVersions).values({ id: crypto.randomUUID(), agentId: a.id, n: n + 1, profile: profileOf(a), by, at: now() })
    })

  const addMemory = (input: { scope: string; kind?: Memory["kind"]; title?: string; text: string; state: Memory["state"]; origin: Memory["origin"]; chatId: string | null; agentId?: string | null; owner?: string; replaces?: string | null; reason?: string | null; keywords?: string; agents?: ReadonlyArray<string> | undefined }) =>
    Effect.gen(function* () {
      const at = now()
      const { owner = LOCAL_ACTOR.id, keywords = "", agents: only = [], ...rest } = input
      // Only a skill can be limited to some agents.
      const m: Memory = { id: crypto.randomUUID(), kind: "fact", title: "", replaces: null, reason: null, agentId: null, ...rest, agents: rest.kind === "skill" ? only : [], createdAt: at, confirmedAt: at }
      const audience = m.scope === "user" ? "owner" : "project"
      // Said again in other small words: the active fact of the same scope and owner is confirmed instead.
      // ponytail: scans the scope's active facts (~1 ms at 1k); add an indexed canonical column past ~10k per scope.
      if (m.kind === "fact") {
        const key = canonical(m.text)
        const rows = yield* db.select({ id: memories.id, text: memories.text }).from(memories).where(and(eq(memories.scope, m.scope), eq(memories.owner, owner), eq(memories.kind, "fact"), eq(memories.state, "active")))
        const same = rows.find((r) => canonical(r.text) === key)
        if (same) {
          yield* db.update(memories).set({ confirmedAt: at }).where(eq(memories.id, same.id))
          return undefined
        }
      }
      const inserted = yield* db.insert(memories).values({ ...m, owner, audience, keywords, normalized: normalize(m.text) }).onConflictDoNothing().returning({ id: memories.id })
      // Said again: the existing active one is confirmed (it ranks first for the prompt's budget).
      if (!inserted.length)
        yield* db.update(memories).set({ confirmedAt: at }).where(and(eq(memories.scope, m.scope), eq(memories.normalized, normalize(m.text)), eq(memories.state, "active")))
      return inserted.length ? m : undefined
    }).pipe(Effect.orDie)
  const keep = (input: { scope: string; kind: Memory["kind"]; title?: string; text: string; origin: Memory["origin"]; chatId: string | null; agentId?: string | null; owner?: string; replaces?: string | null; reason?: string | null; keywords?: string }, by = "zorel") =>
    Effect.gen(function* () {
      const target = input.replaces ? yield* memory(input.replaces) : undefined
      if (input.kind === "skill" && target && target.state === "active") {
        yield* db.insert(memoryVersions).values({ id: crypto.randomUUID(), memoryId: target.id, title: target.title, text: target.text, by, at: now() })
        yield* db.update(memories).set({ title: input.title ?? target.title, text: input.text, normalized: normalize(input.text), confirmedAt: now() }).where(eq(memories.id, target.id))
        return yield* memory(target.id)
      }
      const kept = yield* addMemory({ ...input, replaces: target?.state === "active" ? target.id : null, state: "active" })
      if (kept && target?.state === "active") yield* db.update(memories).set({ state: "forgotten" }).where(eq(memories.id, target.id))
      return kept
    }).pipe(Effect.orDie)

  return {
    // Everything `e` does through this store in one transaction (the SQL client keeps the fiber on the transaction's
    // connection): it all lands, or a defect rolls it all back (spec 023's import).
    atomically: <A, R>(e: Effect.Effect<A, never, R>) => Effect.orDie(db.transaction(() => e)),
    // ---------- projects ----------
    // Placed projects in their manual order; new ones (no position yet) first, newest on top.
    projects: (): Effect.Effect<Project[]> =>
      Effect.orDie(
        db
          .select({ id: projects.id, name: projects.name, brief: projects.brief, path: projects.path, agentIds: projects.agentIds, teamIds: projects.teamIds, sharedBrowser: projects.sharedBrowser, createdAt: projects.createdAt })
          .from(projects)
          .orderBy(sql`${projects.position} is not null`, asc(projects.position), desc(projects.createdAt))
      ),
    // Positions follow the given order; ids that aren't projects are ignored.
    reorderProjects: (ids: ReadonlyArray<string>) =>
      Effect.orDie(db.transaction((tx) => Effect.forEach(ids, (id, i) => tx.update(projects).set({ position: i }).where(eq(projects.id, id)), { discard: true }))),
    project,
    createProject: (input: { name: string; brief: string; path?: string | null | undefined }) =>
      Effect.gen(function* () {
        const p: Project = { id: crypto.randomUUID(), ...input, path: input.path ?? null, agentIds: [], teamIds: [], sharedBrowser: false, createdAt: now() }
        yield* db.insert(projects).values(p)
        return p
      }).pipe(Effect.orDie),
    updateProject: (id: string, input: { name?: string | undefined; brief?: string | undefined; path?: string | null | undefined; agentIds?: ReadonlyArray<string> | undefined; teamIds?: ReadonlyArray<string> | undefined; sharedBrowser?: boolean | undefined }) =>
      Effect.gen(function* () {
        const set = defined(input)
        if (Object.keys(set).length) yield* db.update(projects).set(set).where(eq(projects.id, id))
        return yield* project(id)
      }).pipe(Effect.orDie),
    removeProject: (id: string) =>
      pageLock.withPermit(
        Effect.orDie(
          Effect.gen(function* () {
            const gone = yield* db.transaction((tx) =>
              Effect.gen(function* () {
                const own = yield* tx.select({ id: agents.id }).from(agents).where(eq(agents.projectId, id))
                const scopes = [`project:${id}`, ...own.map((a) => `agent:${a.id}`)]
                const files = yield* tx.select({ file: pages.file }).from(pages).where(inArray(pages.scope, scopes))
                yield* tx.delete(memories).where(inArray(memories.scope, scopes))
                yield* tx.delete(entities).where(inArray(entities.scope, scopes)) // its map: links and bridges cascade
                yield* tx.delete(pages).where(inArray(pages.scope, scopes)) // versions cascade
                yield* tx.delete(projects).where(eq(projects.id, id)) // agents, chats and MCP servers cascade
                return files
              })
            )
            yield* removePageFiles(gone)
          })
        )
      ),

    // ---------- agents ----------
    agents: (): Effect.Effect<Agent[]> => Effect.orDie(db.select().from(agents).orderBy(asc(agents.createdAt))),
    agent,
    createAgent: (input: { projectId: string | null; name: string; title?: string | undefined; description?: string | undefined; instructions: string; model: string; accountId?: string | null | undefined; effort?: Effort | null | undefined; failover?: ReadonlyArray<FailoverTarget> | undefined; access?: Access | undefined; permissions?: AgentPermissions | undefined; builtin?: "zorel" | "installer" | undefined; memory?: Agent["memory"] | undefined; knowledge?: Agent["knowledge"] | undefined; color?: string | null | undefined }, by = "you") =>
      Effect.gen(function* () {
        const a: Agent = { id: crypto.randomUUID(), archivedAt: null, monthlyTokens: null, replyTokens: null, ...input, title: input.title ?? "", description: input.description ?? "", accountId: input.accountId ?? null, effort: input.effort ?? null, failover: input.failover ?? [], access: input.access ?? "workspace", permissions: input.permissions ?? DEFAULT_PERMISSIONS, builtin: input.builtin ?? null, memory: input.memory ?? "ask", knowledge: input.knowledge ?? "write", color: input.color ?? null, createdAt: now() }
        yield* db.insert(agents).values(a)
        yield* addVersion(a, by)
        return a
      }).pipe(Effect.orDie),
    updateAgent: (id: string, input: { name?: string | undefined; title?: string | undefined; description?: string | undefined; instructions?: string | undefined; model?: string | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; failover?: ReadonlyArray<FailoverTarget> | undefined; access?: Access | undefined; permissions?: AgentPermissions | undefined; archivedAt?: number | null | undefined; monthlyTokens?: number | null | undefined; replyTokens?: number | null | undefined; memory?: Agent["memory"] | undefined; knowledge?: Agent["knowledge"] | undefined; color?: string | null | undefined }, by = "you") =>
      Effect.gen(function* () {
        const before = yield* agent(id)
        const set = defined(input)
        if (!before || !Object.keys(set).length) return before
        // An agent from before versions existed: its current profile becomes version 1 first.
        const [{ count = 0 } = {}] = yield* db.select({ count: sql<number>`count(*)` }).from(agentVersions).where(eq(agentVersions.agentId, id))
        if (!count) yield* addVersion(before, "you")
        yield* db.update(agents).set(set).where(eq(agents.id, id))
        const after = (yield* agent(id))!
        if (JSON.stringify(profileOf(after)) !== JSON.stringify(profileOf(before))) yield* addVersion(after, by)
        return after
      }).pipe(Effect.orDie),
    // ---------- teams (spec 010) ----------
    // Each with its members in order; oldest team first.
    teams: (): Effect.Effect<AgentTeam[]> =>
      Effect.orDie(
        Effect.gen(function* () {
          const rows = yield* db.select().from(agentTeams).orderBy(asc(agentTeams.createdAt))
          const ms = yield* db.select().from(agentTeamMembers).orderBy(asc(agentTeamMembers.position))
          return rows.map((t) => ({ ...t, handle: handleFromName(t.name), agentIds: ms.filter((m) => m.teamId === t.id).map((m) => m.agentId) }))
        })
      ),
    createTeam: (input: { projectId: string | null; name: string; agentIds: ReadonlyArray<string> }) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            const t = { id: crypto.randomUUID(), projectId: input.projectId, name: input.name, createdAt: now(), updatedAt: now() }
            yield* tx.insert(agentTeams).values(t)
            yield* setTeamMembers(tx, t.id, input.agentIds)
            return t.id
          })
        )
      ),
    updateTeam: (id: string, input: { name?: string | undefined; agentIds?: ReadonlyArray<string> | undefined }) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.update(agentTeams).set({ ...(input.name !== undefined && { name: input.name }), updatedAt: now() }).where(eq(agentTeams.id, id))
            if (input.agentIds) yield* setTeamMembers(tx, id, input.agentIds)
          })
        )
      ),
    removeTeam: (id: string) => Effect.orDie(db.delete(agentTeams).where(eq(agentTeams.id, id))),
    // Which teams hold an agent: it joins the new ones last, leaves the others, keeps its place in the rest.
    setAgentTeams: (agentId: string, teamIds: ReadonlyArray<string>) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            const have = yield* tx.select().from(agentTeamMembers).where(eq(agentTeamMembers.agentId, agentId))
            const keep = new Set(teamIds)
            const drop = have.filter((m) => !keep.has(m.teamId)).map((m) => m.teamId)
            if (drop.length) yield* tx.delete(agentTeamMembers).where(and(eq(agentTeamMembers.agentId, agentId), inArray(agentTeamMembers.teamId, drop)))
            for (const teamId of [...keep].filter((t) => !have.some((m) => m.teamId === t))) {
              const [{ n = -1 } = {}] = yield* tx.select({ n: sql<number>`coalesce(max(${agentTeamMembers.position}), -1)` }).from(agentTeamMembers).where(eq(agentTeamMembers.teamId, teamId))
              yield* tx.insert(agentTeamMembers).values({ teamId, agentId, position: Number(n) + 1 })
              yield* tx.update(agentTeams).set({ updatedAt: now() }).where(eq(agentTeams.id, teamId))
            }
          })
        )
      ),
    // The tokens (input + output) an agent's turns used since a time (its month, for its monthly limit).
    agentTokensSince: (agentId: string, since: number) =>
      Effect.orDie(
        db
          .select({ n: sql<number>`coalesce(sum(${turns.inputTokens} + ${turns.outputTokens}), 0)` })
          .from(turns)
          .where(and(eq(turns.agentId, agentId), gte(turns.createdAt, since)))
          .pipe(
            // The routines' cheap checks (spec 012) count toward the same month.
            Effect.flatMap((r) =>
              db
                .select({ n: sql<number>`coalesce(sum(${routineRuns.triageTokens}), 0)` })
                .from(routineRuns)
                .innerJoin(routines, eq(routines.id, routineRuns.routineId))
                .where(and(eq(routines.agentId, agentId), gte(routineRuns.createdAt, since)))
                .pipe(Effect.map((t) => Number(r[0]?.n ?? 0) + Number(t[0]?.n ?? 0)))
            )
          )
      ),
    // Newest first.
    // An agent's runs, newest first (the last `limit`): the turn, and its reply's steps and first words.
    agentRuns: (agentId: string, limit = 200) =>
      Effect.orDie(
        db
          .select({ t: turns, steps: messages.steps, text: messages.text })
          .from(turns)
          .leftJoin(messages, eq(messages.id, turns.messageId))
          .where(and(eq(turns.agentId, agentId), ne(turns.state, "queued")))
          .orderBy(desc(turns.createdAt))
          .limit(limit)
          .pipe(
            Effect.map((rows) =>
              rows.map(({ t, steps, text }) => ({
                turnId: t.id, chatId: t.chatId, messageId: t.messageId, state: t.state, startedAt: t.startedAt, endedAt: t.endedAt, error: t.error,
                inputTokens: t.inputTokens, outputTokens: t.outputTokens,
                preview: (text ?? t.partialText).replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS),
                steps: steps ? (JSON.parse(steps) as Step[]) : []
              }))
            )
          )
      ),
    agentVersions: (agentId: string) => Effect.orDie(db.select().from(agentVersions).where(eq(agentVersions.agentId, agentId)).orderBy(desc(agentVersions.n))),
    removeAgent: (id: string) =>
      pageLock.withPermit(
        Effect.orDie(
          Effect.gen(function* () {
            const gone = yield* db.transaction((tx) =>
              Effect.gen(function* () {
                const files = yield* tx.select({ file: pages.file }).from(pages).where(eq(pages.scope, `agent:${id}`))
                yield* tx.delete(memories).where(eq(memories.scope, `agent:${id}`))
                yield* tx.delete(pages).where(eq(pages.scope, `agent:${id}`))
                yield* tx.delete(agents).where(eq(agents.id, id))
                // A projects' list of agents keeps no id of a deleted agent (the app would count it and the API would 404).
                const inProjects = (yield* tx.select({ id: projects.id, agentIds: projects.agentIds }).from(projects)).filter((p) => p.agentIds.includes(id))
                for (const p of inProjects) yield* tx.update(projects).set({ agentIds: p.agentIds.filter((a) => a !== id) }).where(eq(projects.id, p.id))
                return files
              })
            )
            yield* removePageFiles(gone)
          })
        )
      ),

    // ---------- knowledge pages (phase 3b) ----------
    pages: () => Effect.orDie(db.select().from(pages).orderBy(desc(pages.updatedAt))),
    page: (id: string) => Effect.orDie(db.select().from(pages).where(eq(pages.id, id)).pipe(Effect.map(first))),
    // Every change of title or body is kept as a version (the first one too), with who made it; the file follows.
    savePage: (input: { id?: string | undefined; scope: string; title: string; body: string }, by = "you") =>
      pageLock.withPermit(
        Effect.gen(function* () {
          const at = now()
          const existing = input.id ? (yield* db.select().from(pages).where(eq(pages.id, input.id)))[0] : undefined
          const id = existing?.id ?? crypto.randomUUID()
          if (existing) {
            if (existing.title === input.title && existing.body === input.body) return existing
            yield* db.update(pages).set({ title: input.title, body: input.body, updatedAt: at }).where(eq(pages.id, id))
          } else yield* db.insert(pages).values({ id, scope: input.scope, title: input.title, body: input.body, pinned: false, updatedAt: at, createdAt: at })
          yield* addPageVersion(id, input.title, input.body, by, at)
          return yield* writePageFile((yield* db.select().from(pages).where(eq(pages.id, id)))[0]!)
        }).pipe(Effect.orDie)
      ),
    pinPage: (id: string, pinned: boolean) =>
      pageLock.withPermit(
        Effect.gen(function* () {
          yield* db.update(pages).set({ pinned }).where(eq(pages.id, id))
          const row = (yield* db.select().from(pages).where(eq(pages.id, id)))[0]
          if (row) yield* writePageFile(row)
        }).pipe(Effect.orDie)
      ),
    removePage: (id: string) =>
      pageLock.withPermit(
        Effect.gen(function* () {
          const gone = yield* db.delete(pages).where(eq(pages.id, id)).returning({ file: pages.file })
          yield* removePageFiles(gone)
        }).pipe(Effect.orDie)
      ),
    // Brings the folder and the rows together. A file edited, added or moved outside Zorel updates its page (a
    // version by "outside"); a row without its file gets it written (first run, an imported workspace), unless
    // `deleted` says the folder lost it while Zorel watched it, then the page goes. A file whose scope can't be
    // told (no front matter, a folder nobody owns) is left alone.
    syncPages: (deleted = false) =>
      !pagesDir
        ? Effect.succeed({ imported: 0, updated: 0, written: 0, removed: 0 })
        : pageLock.withPermit(
            Effect.gen(function* () {
              const report = { imported: 0, updated: 0, written: 0, removed: 0 }
              const rows = yield* db.select().from(pages)
              const matched = new Set<string>()
              const disk = markdownFiles(pagesDir)
              for (const file of disk) {
                const text = readText(pathOf(file))
                const hash = hashOf(text)
                const parsed = parsePageText(text)
                const row = rows.find((r) => r.file === file) ?? (parsed.id ? rows.find((r) => r.id === parsed.id && !matched.has(r.id) && !(r.file && disk.includes(r.file))) : undefined) // moved or renamed outside
                if (row) matched.add(row.id)
                if (row && row.file === file && row.hash === hash) continue
                const title = parsed.title ?? titleOfFile(file)
                const at = now()
                if (row) {
                  const changed = row.title !== title || row.body !== parsed.body
                  yield* db.update(pages).set({ title, body: parsed.body, pinned: parsed.pinned ?? row.pinned, file, hash, ...(changed && { updatedAt: at }) }).where(eq(pages.id, row.id))
                  if (changed) yield* addPageVersion(row.id, title, parsed.body, "outside", at)
                  report.updated++
                  continue
                }
                const scope = yield* scopeOfFile(file, parsed.scope, rows)
                if (!scope) continue
                const id = parsed.id && !rows.some((r) => r.id === parsed.id) ? parsed.id : crypto.randomUUID()
                yield* db.insert(pages).values({ id, scope, title, body: parsed.body, pinned: parsed.pinned ?? false, file, hash, updatedAt: at, createdAt: at })
                yield* addPageVersion(id, title, parsed.body, "outside", at)
                matched.add(id)
                report.imported++
                // Its front matter gets the id and scope, so a later rename or move keeps it the same page.
                if (parsed.id !== id || parsed.scope !== scope) yield* writePageFile((yield* db.select().from(pages).where(eq(pages.id, id)))[0]!)
              }
              for (const r of rows) {
                if (matched.has(r.id)) continue
                if (deleted && r.file) {
                  yield* db.delete(pages).where(eq(pages.id, r.id))
                  report.removed++
                } else {
                  yield* writePageFile(r)
                  report.written++
                }
              }
              return report
            }).pipe(Effect.orDie)
          ),
    pageVersions: (pageId: string) => Effect.orDie(db.select().from(pageVersions).where(eq(pageVersions.pageId, pageId)).orderBy(desc(pageVersions.n))),
    // BM25 over title + body in the scopes; the words around the first match.
    searchPages: (scopes: ReadonlyArray<string>, query: string, limit: number) => {
      const match = ftsQuery(query)
      if (!match || !scopes.length) return Effect.succeed([] as Array<typeof pages.$inferSelect>)
      return Effect.orDie(
        db.all<typeof pages.$inferSelect>(
          sql`SELECT pages.* FROM page_index JOIN pages ON pages.id = page_index.id
              WHERE page_index MATCH ${match} AND ${inArray(pages.scope, [...scopes])}
              ORDER BY bm25(page_index) LIMIT ${limit}`
        )
      )
    },
    hasPages: (scopes: ReadonlyArray<string>) =>
      scopes.length ? Effect.orDie(db.select({ id: pages.id }).from(pages).where(inArray(pages.scope, [...scopes])).limit(1).pipe(Effect.map((r) => r.length > 0))) : Effect.succeed(false),
    // A page in the scopes by id or exact title (case aside), without loading every page's body.
    pageIn: (scopes: ReadonlyArray<string>, ref: string) =>
      scopes.length
        ? Effect.orDie(db.select().from(pages).where(and(inArray(pages.scope, [...scopes]), sql`(${pages.id} = ${ref} OR lower(${pages.title}) = lower(${ref}))`)).limit(1).pipe(Effect.map(first)))
        : Effect.succeed(undefined),
    pinnedPages: (scopes: ReadonlyArray<string>) =>
      scopes.length ? Effect.orDie(db.select({ id: pages.id, scope: pages.scope, title: pages.title, body: pages.body, updatedAt: pages.updatedAt }).from(pages).where(and(eq(pages.pinned, true), inArray(pages.scope, [...scopes]))).orderBy(asc(pages.createdAt))) : Effect.succeed([]),

    // ---------- routines (phase 7) ----------
    routines: () => Effect.orDie(db.select().from(routines).orderBy(asc(routines.createdAt))),
    routine: (id: string) => Effect.orDie(db.select().from(routines).where(eq(routines.id, id)).pipe(Effect.map(first))),
    routineByToken: (token: string) => Effect.orDie(db.select().from(routines).where(eq(routines.token, token)).pipe(Effect.map(first))),
    createRoutine: (input: { agentId: string; chatId: string; name: string; prompt: string; cron: string | null; token: string | null; nextRunAt: number | null; watch: RoutineWatch | null } & { [K in keyof RoutineSettings]?: RoutineSettings[K] | undefined }) =>
      Effect.gen(function* () {
        const r = { id: crypto.randomUUID(), ...ROUTINE_DEFAULTS, ...defined(input), watchSeen: null, watchAt: null, enabled: true, lastRunAt: null, lastStatus: null, dayRanOn: null, version: null, schedule: null, watchEvery: 5, createdAt: now() } as typeof routines.$inferSelect
        yield* db.insert(routines).values(r)
        return r
      }).pipe(Effect.orDie),
    updateRoutine: (id: string, input: { [K in "name" | "prompt" | "cron" | "token" | "watch" | "watchSeen" | "watchAt" | "enabled" | "nextRunAt" | "lastRunAt" | "lastStatus" | "onDayStart" | "dayRanOn" | "lookFirst" | "delivery" | "tell" | "urgent" | "version" | "schedule" | "watchEvery" | "runIn" | "runChatId"]?: (typeof routines.$inferInsert)[K] | undefined }) =>
      Effect.gen(function* () {
        const set = defined(input)
        if (Object.keys(set).length) yield* db.update(routines).set(set).where(eq(routines.id, id))
        return (yield* db.select().from(routines).where(eq(routines.id, id)))[0]
      }).pipe(Effect.orDie),
    removeRoutine: (id: string) => Effect.orDie(db.delete(routines).where(eq(routines.id, id)).pipe(Effect.asVoid)),
    // Enabled, scheduled and due by `at`.
    // Enabled and watching a connector.
    watchingRoutines: () => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), isNotNull(routines.watch)))),
    dueRoutines: (at: number) => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), sql`${routines.nextRunAt} <= ${at}`))),
    dayStartRoutines: () => Effect.orDie(db.select().from(routines).where(and(eq(routines.enabled, true), eq(routines.onDayStart, true)))),

    // ---------- routine runs (spec 012) ----------
    addRun: (input: { routineId: string; trigger: RunRow["trigger"]; state: RunRow["state"]; payload?: unknown; label?: string | null; version?: number | null }) =>
      Effect.gen(function* () {
        const row: RunRow = {
          id: crypto.randomUUID(), routineId: input.routineId, trigger: input.trigger, payload: input.payload ?? null, label: input.label ?? null, state: input.state,
          outcome: null, summary: "", report: "", turnId: null, messageId: null, triageTokens: 0, cost: null, held: false, deliveredAt: null, deliveryNote: null, readAt: null,
          createdAt: now(), startedAt: input.state === "running" ? now() : null, endedAt: null, version: input.version ?? null, chatId: null
        }
        yield* db.insert(routineRuns).values(row)
        return row
      }).pipe(Effect.orDie),
    updateRun: (id: string, set: Partial<Omit<RunRow, "id" | "routineId" | "createdAt">>) =>
      Effect.gen(function* () {
        const values = defined(set)
        if (Object.keys(values).length) yield* db.update(routineRuns).set(values).where(eq(routineRuns.id, id))
        return (yield* db.select().from(routineRuns).where(eq(routineRuns.id, id)))[0]
      }).pipe(Effect.orDie),
    routineRun: (id: string) => Effect.orDie(db.select().from(routineRuns).where(eq(routineRuns.id, id)).pipe(Effect.map(first))),
    routineRunsIn: (state: RunRow["state"]) => Effect.orDie(db.select().from(routineRuns).where(eq(routineRuns.state, state)).orderBy(asc(routineRuns.createdAt))),
    // The run going on in a chat (a routine that runs in a picked or a new chat): at most one per routine.
    runningRunInChat: (chatId: string) => Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.chatId, chatId), eq(routineRuns.state, "running"))).pipe(Effect.map(first))),
    runningRun: (routineId: string) => Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "running"))).pipe(Effect.map(first))),
    countQueued: (routineId: string) =>
      Effect.orDie(db.select({ n: sql<number>`count(*)` }).from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "queued"))).pipe(Effect.map((r) => Number(r[0]?.n ?? 0)))),
    // The last finished run that reached the agent (its report is the next run's "what changed" baseline).
    lastReport: (routineId: string) =>
      Effect.orDie(
        db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "done"), or(isNotNull(routineRuns.turnId), isNotNull(routineRuns.version)), ne(routineRuns.report, "")))
          .orderBy(desc(routineRuns.createdAt)).limit(1).pipe(Effect.map(first))
      ),
    routineRunsOf: (routineId: string, before = Number.MAX_SAFE_INTEGER, limit = 50) =>
      Effect.orDie(db.select().from(routineRuns).where(and(eq(routineRuns.routineId, routineId), lt(routineRuns.createdAt, before))).orderBy(desc(routineRuns.createdAt)).limit(limit)),
    routineRunsBetween: (from: number, to: number) =>
      Effect.orDie(db.select().from(routineRuns).where(and(gte(routineRuns.createdAt, from), lt(routineRuns.createdAt, to))).orderBy(asc(routineRuns.createdAt))),
    readRoutineRuns: (ids: ReadonlyArray<string>) =>
      Effect.orDie(db.update(routineRuns).set({ readAt: now() }).where(and(inArray(routineRuns.id, [...ids]), isNull(routineRuns.readAt))).pipe(Effect.asVoid)),
    clearRoutineRuns: (routineId: string) => Effect.orDie(db.delete(routineRuns).where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.state, "done"))).pipe(Effect.asVoid)),
    // Retention (FR-017): finished runs older than `before` go, except each routine's newest `keep`.
    pruneRoutineRuns: (before: number, keep = 50) =>
      Effect.orDie(
        db.run(sql`DELETE FROM routine_runs WHERE state = 'done' AND created_at < ${before} AND id NOT IN (
          SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY routine_id ORDER BY created_at DESC, id DESC) AS n FROM routine_runs WHERE state = 'done') WHERE n <= ${keep})`).pipe(Effect.asVoid)
      ),
    // ---------- routine flows (spec 013) ----------
    // A new version of a routine's flow, made current. ponytail: read-then-insert, one server owns the database.
    addVersion: (routineId: string, graph: FlowGraph) =>
      Effect.gen(function* () {
        const last = yield* db.select({ n: sql<number>`max(${routineVersions.n})` }).from(routineVersions).where(eq(routineVersions.routineId, routineId))
        const n = Number(last[0]?.n ?? 0) + 1
        yield* db.insert(routineVersions).values({ routineId, n, graph, createdAt: now() })
        yield* db.update(routines).set({ version: n }).where(eq(routines.id, routineId))
        return n
      }).pipe(Effect.orDie),
    versionOf: (routineId: string, n: number) =>
      Effect.orDie(db.select().from(routineVersions).where(and(eq(routineVersions.routineId, routineId), eq(routineVersions.n, n))).pipe(Effect.map((r) => r[0]?.graph))),
    addRunStep: (input: { runId: string; nodeId: string; attempt?: number; input?: string; state?: StepRow["state"] }) =>
      Effect.gen(function* () {
        const row: StepRow = {
          id: crypto.randomUUID(), runId: input.runId, nodeId: input.nodeId, attempt: input.attempt ?? 1, state: input.state ?? "running", branch: null,
          input: input.input ?? "", output: "", outputFile: null, mayHaveWritten: false, error: null, startedAt: now(), endedAt: null
        }
        yield* db.insert(routineRunSteps).values(row)
        return row
      }).pipe(Effect.orDie),
    updateRunStep: (id: string, set: Partial<Omit<StepRow, "id" | "runId" | "nodeId">>) =>
      Effect.gen(function* () {
        const values = defined(set)
        if (Object.keys(values).length) yield* db.update(routineRunSteps).set(values).where(eq(routineRunSteps.id, id))
        return (yield* db.select().from(routineRunSteps).where(eq(routineRunSteps.id, id)))[0]
      }).pipe(Effect.orDie),
    runStepsIn: (state: StepRow["state"]) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.state, state))),
    runStep: (id: string) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.id, id)).pipe(Effect.map(first))),
    stepsOfRun: (runId: string) => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.runId, runId)).orderBy(asc(routineRunSteps.startedAt), asc(routineRunSteps.attempt))),
    // Steps the person must settle (a write that may have gone out), across routines.
    uncertainSteps: () => Effect.orDie(db.select().from(routineRunSteps).where(eq(routineRunSteps.state, "uncertain")).orderBy(asc(routineRunSteps.startedAt))),

    messageText: (id: string) => Effect.orDie(db.select({ text: messages.text }).from(messages).where(eq(messages.id, id)).pipe(Effect.map((r) => r[0]?.text))),
    setMessageText: (id: string, text: string) => Effect.orDie(db.update(messages).set({ text }).where(eq(messages.id, id)).pipe(Effect.asVoid)),

    // ---------- chats and messages ----------
    chats: () => Effect.orDie(db.select().from(chats).where(eq(chats.hidden, false)).orderBy(desc(chats.createdAt)).pipe(Effect.flatMap(withMembers))),
    // A screen's own conversations (the Builder's) in a project or General: replaced each time the screen opens.
    // Hidden chats (the Builder's) of a project, created before `before` (ms).
    hiddenChats: (projectId: string | null, before: number) =>
      Effect.orDie(db.select({ id: chats.id }).from(chats).where(and(eq(chats.hidden, true), lt(chats.createdAt, before), projectId ? eq(chats.projectId, projectId) : isNull(chats.projectId)))),
    // Only chats already in that group move: a chat never changes project by reordering.
    reorderChats: (projectId: string | null, ids: ReadonlyArray<string>) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.forEach(
            ids,
            (id, i) => tx.update(chats).set({ position: i }).where(and(eq(chats.id, id), projectId === null ? isNull(chats.projectId) : eq(chats.projectId, projectId))),
            { discard: true }
          )
        )
      ),
    chat,
    createChat: (input: { projectId: string | null; agentIds: ReadonlyArray<string>; model: string; modelPinned?: boolean | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; access?: Access | null | undefined; hidden?: boolean | undefined; title?: string | undefined; taskOf?: string | null | undefined; taskBy?: string | null | undefined; parentId?: string | null | undefined; ownerId?: string | null | undefined; people?: ReadonlyArray<{ personId: string; role: "owner" | "member" }> | undefined }) =>
      Effect.gen(function* () {
        const id = crypto.randomUUID()
        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(chats).values({ id, projectId: input.projectId, title: input.title ?? "New chat", model: input.model, modelPinned: input.modelPinned ?? false, accountId: input.accountId ?? null, effort: input.effort ?? null, access: input.access ?? null, hidden: input.hidden ?? false, taskOf: input.taskOf ?? null, taskBy: input.taskBy ?? null, parentId: input.parentId ?? null, ownerId: input.ownerId ?? null, createdAt: now() })
            yield* setMembers(tx, id, input.agentIds)
            if (input.people?.length) yield* setPeople(tx, id, input.ownerId ?? null, input.people) // spec 030: shared from the start
          })
        )
        return (yield* chat(id))!
      }).pipe(Effect.orDie),
    // Tasks still owing a result (zorel_start_task), and closing one once its result went back.
    // Task chats still open; chatId: only the ones that chat gave, id: only that task chat.
    openTasks: (only: { readonly chatId?: string; readonly id?: string } = {}) =>
      Effect.orDie(
        db
          .select({ id: chats.id, taskOf: chats.taskOf, taskBy: chats.taskBy })
          .from(chats)
          .where(and(sql`${chats.taskOf} is not null`, only.chatId === undefined ? undefined : eq(chats.taskOf, only.chatId), only.id === undefined ? undefined : eq(chats.id, only.id)))
      ),
    closeTask: (id: string) => Effect.orDie(db.update(chats).set({ taskOf: null }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    // Tasks (spec 027): stored are open or closed and the last report's outcome; the live state is derived by the clients.
    // A planned task's text (made by hand, not started): read when it starts.
    taskDetail: (id: string) => Effect.orDie(db.select({ detail: tasks.detail }).from(tasks).where(eq(tasks.id, id)).pipe(Effect.map((r) => r[0]?.detail ?? null))),
    createTask: (input: { chatId: string; taskChatId: string | null; agentId: string; byAgentId: string | null; title: string; detail?: string | null }) =>
      Effect.gen(function* () {
        const at = now()
        const row = { id: crypto.randomUUID(), ...input, closed: null, outcome: null, createdAt: at, updatedAt: at, closedAt: null }
        yield* db.insert(tasks).values(row)
        return row
      }).pipe(Effect.orDie),
    // Open tasks (newest first), or closed ones (newest closed first, `before` pages them). Filters: a project, a chat.
    // hidden: chats the person doesn't see, left out in the query (before the limit), so a page is full of what they see.
    tasks: (q: { open: boolean; projectId?: string | undefined; chatId?: string | undefined; before?: number | undefined; limit: number; hidden?: ReadonlyArray<string> | undefined }) =>
      Effect.orDie(
        db
          .select({ task: tasks, projectId: chats.projectId, chatTitle: chats.title })
          .from(tasks)
          .innerJoin(chats, eq(chats.id, tasks.chatId))
          .where(
            and(
              q.open ? isNull(tasks.closed) : isNotNull(tasks.closed),
              q.open || q.before === undefined ? undefined : lt(tasks.closedAt, q.before),
              q.projectId === undefined ? undefined : eq(chats.projectId, q.projectId),
              q.chatId === undefined ? undefined : eq(tasks.chatId, q.chatId),
              q.hidden?.length ? notInArray(tasks.chatId, [...q.hidden]) : undefined
            )
          )
          .orderBy(...(q.open ? [desc(tasks.createdAt)] : [desc(tasks.closedAt)]))
          .limit(q.limit)
          .pipe(Effect.map((rows) => rows.map(taskView)))
      ),
    task: (id: string) =>
      Effect.orDie(
        db
          .select({ task: tasks, projectId: chats.projectId, chatTitle: chats.title })
          .from(tasks)
          .innerJoin(chats, eq(chats.id, tasks.chatId))
          .where(eq(tasks.id, id))
          .pipe(Effect.map((rows) => (rows[0] ? taskView(rows[0]) : undefined)))
      ),
    // ---------- signals (spec 033): the central log sources normalize into ----------
    // One row per person + source + kind + key; reading the same item again updates when and what. Answers the row.
    recordSignal: (input: { personId: string; source: string; kind: string; key: string; at: number; payload: Record<string, unknown> }) =>
      Effect.orDie(
        db
          .insert(signals)
          .values({ id: crypto.randomUUID(), ...input, payload: JSON.stringify(input.payload), createdAt: now() })
          .onConflictDoUpdate({ target: [signals.personId, signals.source, signals.kind, signals.key], set: { at: input.at, payload: JSON.stringify(input.payload) } })
          .returning()
          .pipe(Effect.map((rows) => ({ ...rows[0]!, payload: JSON.parse(rows[0]!.payload) as Record<string, unknown> })))
      ),
    // A person's signals at or after `since`, oldest first.
    signalsOf: (personId: string, since: number) =>
      Effect.orDie(
        db
          .select()
          .from(signals)
          .where(and(eq(signals.personId, personId), gte(signals.at, since)))
          .orderBy(asc(signals.at))
          .pipe(Effect.map((rows) => rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> }))))
      ),
    pruneSignals: (before: number) => Effect.orDie(db.delete(signals).where(lt(signals.at, before)).pipe(Effect.asVoid)),
    // ---------- suggestions (spec 030, 033) ----------
    // A suggestion for a person; the same item again (open, started or hidden) is ignored. Answers whether it was new.
    addSuggestion: (input: { ownerId: string; connector: string; source: string; kind: string; sourceKey: string; signalId?: string | null; title: string; detail: string; brief?: string; expiresAt?: number | null }) =>
      Effect.orDie(
        db
          .insert(suggestions)
          .values({ id: crypto.randomUUID(), ...input, state: "open", taskId: null, createdAt: now() })
          .onConflictDoNothing()
          .returning({ id: suggestions.id })
          .pipe(Effect.map((rows) => rows.length > 0))
      ),
    // A person's open, unexpired suggestions, newest first, the five the Hoje list shows.
    suggestionsOf: (ownerId: string) =>
      Effect.orDie(
        db
          .select({ id: suggestions.id, connector: suggestions.connector, kind: suggestions.kind, title: suggestions.title, detail: suggestions.detail, state: suggestions.state, taskId: suggestions.taskId, expiresAt: suggestions.expiresAt, createdAt: suggestions.createdAt })
          .from(suggestions)
          .where(and(eq(suggestions.ownerId, ownerId), eq(suggestions.state, "open"), or(isNull(suggestions.expiresAt), gt(suggestions.expiresAt, now()))))
          .orderBy(desc(suggestions.createdAt))
          .limit(5)
      ),
    // Who turned suggestions on (preference `suggestions:<person>` = "1").
    suggestionsOn: () =>
      Effect.orDie(db.select().from(preferences).where(and(sql`${preferences.key} like 'suggestions:%'`, eq(preferences.value, "1"))).pipe(Effect.map((rows) => rows.map((r) => r.key.slice("suggestions:".length))))),
    suggestion: (id: string) => Effect.orDie(db.select().from(suggestions).where(eq(suggestions.id, id)).pipe(Effect.map(first))),
    setSuggestion: (id: string, set: { state: "started" | "hidden"; taskId?: string | null | undefined }) => Effect.orDie(db.update(suggestions).set(set).where(eq(suggestions.id, id)).pipe(Effect.asVoid)),
    // A hand-off's report came back: its outcome on the open task. The task stays open whatever the outcome: "done" puts
    // it in Sua vez until the person reviews it and closes it (spec 030, D8). Answers the chats the reported open tasks
    // live in (D15: their owner hears "Sua vez").
    reportTask: (taskChatId: string, outcome: "done" | "partial" | "blocked") =>
      Effect.orDie(
        db
          .update(tasks)
          .set({ outcome, updatedAt: now() })
          .where(and(eq(tasks.taskChatId, taskChatId), isNull(tasks.closed)))
          .returning({ chatId: tasks.chatId })
          .pipe(Effect.map((rows) => rows.map((r) => r.chatId)))
      ),
    // Spec 030 (D15): the push tokens of a person's active phones.
    pushTokens: (personId: string) =>
      Effect.orDie(
        db
          .select({ token: devices.pushToken })
          .from(devices)
          .where(and(eq(devices.personId, personId), eq(devices.state, "active"), eq(devices.kind, "phone"), isNotNull(devices.pushToken)))
          .pipe(Effect.map((rows) => rows.map((r) => r.token!)))
      ),
    // A planned task (no chat of its own) starts: its chat, once. Answers whether it was still planned.
    setTaskChat: (id: string, taskChatId: string) =>
      Effect.orDie(db.update(tasks).set({ taskChatId, updatedAt: now() }).where(and(eq(tasks.id, id), isNull(tasks.taskChatId))).returning({ id: tasks.id }).pipe(Effect.map((rows) => rows.length > 0))),
    setTaskTitle: (id: string, title: string) => Effect.orDie(db.update(tasks).set({ title, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
    // A hand-off by mention reports on its own task (it has no task chat to report from): partial or blocked, task open.
    setTaskOutcome: (id: string, outcome: "partial" | "blocked") => Effect.orDie(db.update(tasks).set({ outcome, updatedAt: now() }).where(eq(tasks.id, id)).pipe(Effect.asVoid)),
    // The person closes a task ("done" or "dropped") or reopens it (null). The last report's outcome stays.
    setTaskClosed: (id: string, closed: "done" | "dropped" | null) =>
      Effect.orDie(
        Effect.gen(function* () {
          const at = now()
          yield* db.update(tasks).set({ closed, closedAt: closed === null ? null : at, updatedAt: at }).where(eq(tasks.id, id))
        })
      ),
    updateChat: (id: string, input: { resumeAt?: null | undefined; title?: string | undefined; model?: string | undefined; modelPinned?: boolean | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; access?: Access | null | undefined; agentIds?: ReadonlyArray<string> | undefined }) =>
      Effect.gen(function* () {
        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            const set = defined({ title: input.title, model: input.model, modelPinned: input.modelPinned, accountId: input.accountId, effort: input.effort, access: input.access, resumeAt: input.resumeAt })
            if (Object.keys(set).length) yield* tx.update(chats).set(set).where(eq(chats.id, id))
            if (input.agentIds) yield* setMembers(tx, id, input.agentIds)
          })
        )
        return yield* chat(id)
      }).pipe(Effect.orDie),
    setResumeAt: (id: string, resumeAt: number | null) => Effect.orDie(db.update(chats).set({ resumeAt }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    // Chats whose usage-limit pause is over.
    dueResumes: (at: number) => Effect.orDie(db.select({ id: chats.id, resumeAt: chats.resumeAt }).from(chats).where(sql`${chats.resumeAt} <= ${at}`)),
    setWorktree: (id: string, worktree: string | null) => Effect.orDie(db.update(chats).set({ worktree }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    // An agent's own worktree in a chat (null: back to the chat's folder).
    setAgentWorktree: (id: string, agentId: string, wt: AgentWorktree | null) =>
      Effect.orDie(
        Effect.gen(function* () {
          const row = (yield* db.select({ agentWorktrees: chats.agentWorktrees }).from(chats).where(eq(chats.id, id)))[0]
          if (!row) return
          const { [agentId]: _old, ...rest } = row.agentWorktrees
          yield* db.update(chats).set({ agentWorktrees: wt ? { ...rest, [agentId]: wt } : rest }).where(eq(chats.id, id))
        })
      ),
    setSummary: (id: string, summary: string, until: number) => Effect.orDie(db.update(chats).set({ summary, summaryUntil: until, learnedUntil: sql`max(${chats.learnedUntil}, ${until})` }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    // Chats with something the person said that no learning has read yet (after both the summary and the last quiet
    // learning): a start schedules their quiet learning, so closing the app doesn't lose it.
    chatsToLearn: () =>
      Effect.orDie(
        db
          .selectDistinct({ id: chats.id })
          .from(chats)
          .innerJoin(messages, eq(messages.chatId, chats.id))
          .where(and(eq(messages.role, "user"), sql`${messages.at} > max(${chats.summaryUntil}, ${chats.learnedUntil})`))
          .pipe(Effect.map((r) => r.map((x) => x.id)))
      ),
    setLearned: (id: string, until: number) => Effect.orDie(db.update(chats).set({ learnedUntil: until }).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    // Messages containing the words (newest first). ponytail: LIKE scan; FTS5 like memory_index when chats grow large.
    searchMessages: (q: string, limit = 30) => {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      return Effect.orDie(
        db
          .select({ id: messages.id, chatId: messages.chatId, text: messages.text, at: messages.at })
          .from(messages)
          .where(sql`${messages.text} like ${like} escape '\\'`)
          .orderBy(desc(messages.at))
          .limit(limit)
      )
    },
    // "Edit from here": the message at `at` and everything after it go.
    deleteMessagesFrom: (chatId: string, at: number) => Effect.orDie(db.delete(messages).where(and(eq(messages.chatId, chatId), sql`${messages.at} >= ${at}`)).pipe(Effect.asVoid)),
    removeChat: (id: string) => Effect.orDie(db.delete(chats).where(eq(chats.id, id)).pipe(Effect.asVoid)),
    messages: (chatId: string) => withFiles(db.select().from(messages).where(eq(messages.chatId, chatId)).orderBy(asc(messages.at))),
    // The chat's last n messages, oldest first.
    recentMessages: (chatId: string, n: number) =>
      Effect.map(withFiles(db.select().from(messages).where(eq(messages.chatId, chatId)).orderBy(desc(messages.at)).limit(n)), (rows) => rows.reverse()),
    message: (id: string) => Effect.map(withFiles(db.select().from(messages).where(eq(messages.id, id)).limit(1)), first),
    messagesAfter: (chatId: string, at: number) =>
      withFiles(db.select().from(messages).where(and(eq(messages.chatId, chatId), gt(messages.at, at))).orderBy(asc(messages.at))),
    // The messages in (after, until] that came from outside (a webhook's body, a watched connector's items): never
    // a memory's proof (spec 011).
    outsideIds: (chatId: string, after = 0, until = Number.MAX_SAFE_INTEGER) =>
      Effect.orDie(
        db
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.chatId, chatId), eq(messages.outside, true), gt(messages.at, after), lte(messages.at, until)))
          .pipe(Effect.map((r) => new Set(r.map((x) => x.id))))
      ),
    // attachmentIds: files uploaded to this chat beforehand; linked to the message here.
    addMessage: (
      input: Omit<Message, "id" | "at" | "attachments" | "switches" | "turnId" | "changes" | "revertedAt" | "accountId" | "cost" | "durationMs" | "roundOf"> & {
        durationMs?: number | null | undefined
        attachmentIds?: ReadonlyArray<string> | undefined
        switches?: ReadonlyArray<Switch> | undefined
        turnId?: string | null | undefined
        changes?: ReadonlyArray<FileChange> | undefined
        accountId?: string | null | undefined
        cost?: number | null | undefined
        outside?: boolean | undefined // text from outside (spec 011): kept on the row, not sent to the client
        roundOf?: string | null | undefined
      }
    ) =>
      Effect.gen(function* () {
        const { attachmentIds = [], switches = [], turnId = null, changes = [], accountId = null, cost = null, durationMs = null, outside = false, roundOf = null, ...rest } = input
        const base = { id: crypto.randomUUID(), ...rest, switches, turnId, changes, accountId, cost, durationMs, roundOf, revertedAt: null, at: now() }
        yield* db.insert(messages).values({ ...base, steps: JSON.stringify(base.steps), outside })
        let files: Attachment[] = []
        if (attachmentIds.length) {
          const linked = yield* db
            .update(attachments)
            .set({ messageId: base.id })
            .where(and(inArray(attachments.id, [...attachmentIds]), eq(attachments.chatId, base.chatId), isNull(attachments.messageId)))
            .returning()
          files = linked.map(({ id, name, mime, size }) => ({ id, name, mime, size }))
        }
        return { ...base, attachments: files } satisfies Message
      }).pipe(Effect.orDie),

    // ---------- attachments ----------
    addAttachment: (input: Omit<AttachmentRow, "id" | "messageId" | "createdAt"> & { id: string }) =>
      Effect.gen(function* () {
        yield* db.insert(attachments).values({ ...input, messageId: null, createdAt: now() })
        return { id: input.id, name: input.name, mime: input.mime, size: input.size } satisfies Attachment
      }).pipe(Effect.orDie),
    attachment: (id: string) => Effect.orDie(db.select().from(attachments).where(eq(attachments.id, id)).pipe(Effect.map(first))),

    // ---------- memories and skills ----------
    // All, including forgotten ones (the UI offers restore): pending, active, forgotten.
    // owner: only that person's personal memories (user scope) come with the rest; every one when absent (consolidation).
    memories: (owner?: string) =>
      Effect.orDie(
        db
          .select()
          .from(memories)
          .where(owner === undefined ? undefined : or(ne(memories.scope, "user"), eq(memories.owner, owner)))
          .orderBy(sql`${memories.state} = 'forgotten'`, sql`${memories.state} = 'active'`, desc(memories.confirmedAt))
          .pipe(Effect.map((r) => r.map(toMemory)))
      ),
    // What the person asked to forget, so consolidation doesn't propose it again (not even paraphrased).
    forgottenMemories: (scopes: ReadonlyArray<string>, limit = 50, owner = LOCAL_ACTOR.id) =>
      Effect.orDie(
        db
          .select()
          .from(memories)
          .where(and(eq(memories.state, "forgotten"), heard(scopes, owner)))
          .orderBy(desc(memories.confirmedAt))
          .limit(limit)
          .pipe(Effect.map((r) => r.map(toMemory)))
      ),
    memory,
    // forAgent: the agent reading skills (the ones restricted to other agents stay out); undefined: no filter.
    activeMemories: (scopes: ReadonlyArray<string>, kind: Memory["kind"] = "fact", owner = LOCAL_ACTOR.id, forAgent?: string | null) =>
      Effect.orDie(
        db
          .select()
          .from(memories)
          .where(and(eq(memories.state, "active"), eq(memories.kind, kind), heard(scopes, owner), forAgent === undefined ? undefined : seenBy(forAgent)))
          .orderBy(desc(memories.confirmedAt))
          .pipe(Effect.map((r) => r.map(toMemory)))
      ),
    // Already exists (same normalized text in scope): returns undefined and doesn't duplicate or revive a forgotten one.
    // owner: the Actor who created it (or the chat owner, in consolidation). About the person (user scope): only the owner hears.
    // keywords: other words for the same idea, indexed for search only.
    addMemory,
    // Still true (consolidation saw it again): ranks first for the prompt's budget.
    confirmMemories: (ids: ReadonlyArray<string>) =>
      ids.length ? Effect.orDie(db.update(memories).set({ confirmedAt: now() }).where(and(inArray(memories.id, [...ids]), eq(memories.state, "active"))).pipe(Effect.asVoid)) : Effect.void,
    // ---------- the memory's map (entities and relations) ----------
    // Files a fact on the map: each thing it's about becomes an entity of its scope (found by name, alias or a close
    // spelling before a new one is made), mentioned by the fact; its relations join them. A fact of a project or of
    // an agent also hangs off that project's or agent's own point. `known`: the names that are a project or an agent.
    linkMemory: (memoryId: string, scope: string, mapped: Mapped, known: ReadonlyArray<{ id: string; name: string; type: "project" | "agent" }> = []) =>
      Effect.gen(function* () {
        const at = now()
        const ids = new Map<string, string>() // normalized name → entity id
        const resolve = (name: string, wanted: EntityType | "project" | "agent", given: ReadonlyArray<string> = []) =>
          Effect.gen(function* () {
            const norm = normalize(name)
            const extra = given.map(normalize).filter((a) => a && a !== norm)
            if (!norm) return undefined
            if (ids.has(norm)) return ids.get(norm)
            const type = known.find((k) => normalize(k.name) === norm)?.type ?? wanted
            const found = yield* findEntity(scope, norm)
            let id = found?.id
            if (found) {
              const aliases = [...new Set([...found.aliases, ...(found.normalized !== norm ? [norm] : []), ...extra])].filter((a) => a !== found.normalized).slice(-10)
              yield* db.update(entities).set({ weight: sql`${entities.weight} + 1`, usedAt: at, aliases }).where(eq(entities.id, found.id))
            } else {
              id = crypto.randomUUID()
              yield* db.insert(entities).values({ id, scope, name, normalized: norm, type, aliases: [...new Set(extra)].slice(0, 10), createdAt: at, usedAt: at }).onConflictDoNothing()
            }
            ids.set(norm, id!)
            return id
          })
        const own = known.find((k) => `${k.type}:${k.id}` === scope)
        for (const e of [...(own ? [{ name: own.name, type: own.type }] : []), ...mapped.entities]) {
          const id = yield* resolve(e.name, e.type, "aliases" in e ? e.aliases : [])
          if (id) yield* db.insert(memoryEntities).values({ memoryId, entityId: id }).onConflictDoNothing()
        }
        for (const [a, rel, b] of mapped.relations) {
          const [src, dst] = [yield* resolve(a, "subject"), yield* resolve(b, "subject")]
          if (src && dst && src !== dst) yield* db.insert(relations).values({ id: crypto.randomUUID(), scope, src, dst, rel, memoryId, createdAt: at }).onConflictDoNothing()
        }
        return [...ids.values()]
      }).pipe(Effect.orDie),
    // Active and pending facts made before the map existed and not on it yet, oldest first after `after` (the
    // backfill's cursor, so a fact the model found nothing in isn't read again).
    unmappedMemories: (limit: number, after: number, before: number) =>
      Effect.orDie(
        db
          .select()
          .from(memories)
          .where(
            and(
              eq(memories.kind, "fact"),
              inArray(memories.state, ["active", "pending"]),
              gt(memories.createdAt, after),
              lt(memories.createdAt, before),
              sql`NOT EXISTS (SELECT 1 FROM memory_entities me WHERE me.memory_id = ${memories.id})`
            )
          )
          .orderBy(asc(memories.createdAt))
          .limit(limit)
          .pipe(Effect.map((r) => r.map(toMemory)))
      ),
    // The entities of these scopes that a living fact mentions, with how many facts and whether all of them wait.
    entitiesIn: (scopes: ReadonlyArray<string>) =>
      scopes.length
        ? Effect.orDie(
            db.all<{ id: string; scope: string; name: string; type: string; weight: number; facts: number; pending: number; memory_ids: string }>(
              sql`SELECT e.id, e.scope, e.name, e.type, e.weight, count(m.id) AS facts, sum(m.state = 'pending') AS pending, group_concat(m.id) AS memory_ids
                  FROM entities e JOIN memory_entities me ON me.entity_id = e.id JOIN memories m ON m.id = me.memory_id
                  WHERE e.scope IN (${sql.join(scopes.map((x) => sql`${x}`), sql`, `)}) AND m.state IN ('active', 'pending')
                  GROUP BY e.id`
            )
          )
        : Effect.succeed([]),
    entity: (id: string) => Effect.orDie(db.select().from(entities).where(eq(entities.id, id)).pipe(Effect.map(first))),
    // The map's sleep (daily, rules only): points no fact mentions any more go, and twins of one map merge into the
    // heavier one (its facts, relations, bridges, names and weight).
    sleepMap: () =>
      Effect.orDie(
        Effect.gen(function* () {
          const all = yield* db.select().from(entities)
          const linked = new Set((yield* db.selectDistinct({ id: memoryEntities.entityId }).from(memoryEntities)).map((r) => r.id))
          const orphans = all.filter((e) => !linked.has(e.id)).map((e) => e.id)
          if (orphans.length) yield* db.delete(entities).where(inArray(entities.id, orphans))
          const live = all.filter((e) => linked.has(e.id) && e.type !== "project" && e.type !== "agent").sort((a, b) => b.weight - a.weight)
          const gone = new Set<string>()
          for (const keep of live) {
            if (gone.has(keep.id)) continue
            for (const dupe of live) {
              if (dupe === keep || gone.has(dupe.id) || dupe.scope !== keep.scope || !twins(keep, dupe)) continue
              gone.add(dupe.id)
              yield* db.transaction((tx) =>
                Effect.gen(function* () {
                  yield* tx.run(sql`INSERT OR IGNORE INTO memory_entities (memory_id, entity_id) SELECT memory_id, ${keep.id} FROM memory_entities WHERE entity_id = ${dupe.id}`)
                  yield* tx.run(sql`UPDATE OR IGNORE relations SET src = ${keep.id} WHERE src = ${dupe.id}`)
                  yield* tx.run(sql`UPDATE OR IGNORE relations SET dst = ${keep.id} WHERE dst = ${dupe.id}`)
                  yield* tx.run(sql`DELETE FROM relations WHERE src = dst`)
                  yield* tx.run(sql`INSERT OR IGNORE INTO entity_links (a, b, created_at) SELECT min(${keep.id}, o), max(${keep.id}, o), created_at FROM (SELECT CASE WHEN a = ${dupe.id} THEN b ELSE a END AS o, created_at FROM entity_links WHERE a = ${dupe.id} OR b = ${dupe.id})`)
                  const aliases = [...new Set([...keep.aliases, dupe.normalized, ...dupe.aliases])].filter((a) => a !== keep.normalized).slice(-10)
                  Object.assign(keep, { aliases, weight: keep.weight + dupe.weight, usedAt: Math.max(keep.usedAt, dupe.usedAt) }) // a next twin adds to this
                  yield* tx.update(entities).set({ aliases: keep.aliases, weight: keep.weight, usedAt: keep.usedAt }).where(eq(entities.id, keep.id))
                  yield* tx.delete(entities).where(eq(entities.id, dupe.id)) // the rest cascades
                })
              )
            }
          }
          return { removed: orphans.length, merged: gone.size }
        })
      ),
    // Bridges are stored once, the smaller id first.
    connectEntities: (a: string, b: string) => Effect.orDie(db.insert(entityLinks).values({ a: a < b ? a : b, b: a < b ? b : a, createdAt: now() }).onConflictDoNothing().pipe(Effect.asVoid)),
    disconnectEntities: (a: string, b: string) => Effect.orDie(db.delete(entityLinks).where(and(eq(entityLinks.a, a < b ? a : b), eq(entityLinks.b, a < b ? b : a))).pipe(Effect.asVoid)),
    // The bridges touching these entities, with the point on the other side.
    bridgesOf: (ids: ReadonlyArray<string>) =>
      ids.length
        ? Effect.orDie(
            Effect.gen(function* () {
              const rows = yield* db.select().from(entityLinks).where(or(inArray(entityLinks.a, [...ids]), inArray(entityLinks.b, [...ids])))
              const mine = new Set(ids)
              const others = [...new Set(rows.flatMap((r) => [r.a, r.b]).filter((x) => !mine.has(x)))]
              const info = others.length ? yield* db.select({ id: entities.id, scope: entities.scope, name: entities.name, type: entities.type, weight: entities.weight }).from(entities).where(inArray(entities.id, others)) : []
              return { links: rows.map((r) => ({ a: r.a, b: r.b })), others: info }
            })
          )
        : Effect.succeed({ links: [] as Array<{ a: string; b: string }>, others: [] as Array<{ id: string; scope: string; name: string; type: string; weight: number }> }),
    // Every entity of these scopes, for finding the ones a message names (recall's seeds).
    entityNames: (scopes: ReadonlyArray<string>) =>
      scopes.length
        ? Effect.orDie(db.select({ id: entities.id, normalized: entities.normalized, aliases: entities.aliases }).from(entities).where(inArray(entities.scope, [...scopes])))
        : Effect.succeed([] as Array<{ id: string; normalized: string; aliases: ReadonlyArray<string> }>),
    // The active facts of these scopes that mention these entities, with which.
    factsAbout: (entityIds: ReadonlyArray<string>, scopes: ReadonlyArray<string>, owner = LOCAL_ACTOR.id) =>
      entityIds.length && scopes.length
        ? Effect.orDie(
            db
              .select({ m: memories, entityId: memoryEntities.entityId })
              .from(memoryEntities)
              .innerJoin(memories, eq(memories.id, memoryEntities.memoryId))
              .where(and(inArray(memoryEntities.entityId, [...entityIds]), eq(memories.state, "active"), eq(memories.kind, "fact"), heard(scopes, owner)))
              .pipe(Effect.map((rows) => rows.map((r) => ({ memory: toMemory(r.m), entityId: r.entityId }))))
          )
        : Effect.succeed([] as Array<{ memory: Memory; entityId: string }>),
    // The links among these entities: valid relations, then pairs that one living fact names together (unlabeled).
    linksAmong: (ids: ReadonlyArray<string>) =>
      ids.length
        ? Effect.orDie(
            Effect.gen(function* () {
              const list = sql.join(ids.map((x) => sql`${x}`), sql`, `)
              // One IN, the other end checked here: two IN lists of the same ids made SQLite take ~3 ms.
              const among = new Set(ids)
              const named = (yield* db.all<{ a: string; b: string; rel: string }>(
                sql`SELECT src AS a, dst AS b, rel FROM relations WHERE invalid_at IS NULL AND src IN (${list})`
              )).filter((l) => among.has(l.b))
              // Pairs one living fact names together, paired here: SQLite's self-join took ~16 ms at 1k mapped facts.
              const mentions = yield* db.all<{ memory_id: string; entity_id: string }>(
                sql`SELECT me.memory_id, me.entity_id FROM memory_entities me
                    JOIN memories m ON m.id = me.memory_id AND m.state IN ('active', 'pending')
                    WHERE me.entity_id IN (${list})`
              )
              const byFact = new Map<string, string[]>()
              for (const r of mentions) byFact.set(r.memory_id, [...(byFact.get(r.memory_id) ?? []), r.entity_id])
              const pairs = new Set<string>()
              for (const es of byFact.values()) for (const a of es) for (const b of es) if (a < b) pairs.add(`${a}|${b}`)
              const together = [...pairs].map((p) => { const [a, b] = p.split("|") as [string, string]; return { a, b } })
              const seen = new Set(named.map((l) => [l.a, l.b].sort().join("|")))
              return [...named, ...together.filter((l) => !seen.has([l.a, l.b].sort().join("|"))).map((l) => ({ ...l, rel: "" }))]
            })
          )
        : Effect.succeed([] as Array<{ a: string; b: string; rel: string }>),
    removeMemory: (id: string) => Effect.orDie(db.delete(memories).where(eq(memories.id, id)).pipe(Effect.asVoid)), // versions cascade
    // Another memory of the scope already says this (the unique key would refuse the edit).
    textTaken: (id: string, scope: string, text: string) =>
      Effect.orDie(db.select({ id: memories.id }).from(memories).where(and(eq(memories.scope, scope), eq(memories.normalized, normalize(text)), ne(memories.id, id))).pipe(Effect.map((r) => r.length > 0))),
    // A changed text or title keeps the one before as a version (by: who changed it).
    updateMemory: (id: string, input: { scope?: string | undefined; state?: Memory["state"] | undefined; title?: string | undefined; text?: string | undefined; essential?: boolean | undefined; agents?: ReadonlyArray<string> | undefined }, by = "you") =>
      Effect.gen(function* () {
        const before = yield* memory(id)
        if (before && ((input.text !== undefined && input.text !== before.text) || (input.title !== undefined && input.title !== before.title)))
          yield* db.insert(memoryVersions).values({ id: crypto.randomUUID(), memoryId: id, title: before.title, text: before.text, by, at: now() })
        // A move to "you" makes it the owner's alone, like one created there (audience: see addMemory).
        const audience = input.scope === undefined ? undefined : input.scope === "user" ? ("owner" as const) : ("project" as const)
        const set = defined({ ...input, audience, normalized: input.text && normalize(input.text), confirmedAt: now() })
        yield* db.update(memories).set(set).where(eq(memories.id, id))
        return yield* memory(id)
      }).pipe(Effect.orDie),
    memoryVersions: (memoryId: string) =>
      Effect.orDie(db.select({ id: memoryVersions.id, title: memoryVersions.title, text: memoryVersions.text, by: memoryVersions.by, at: memoryVersions.at }).from(memoryVersions).where(eq(memoryVersions.memoryId, memoryId)).orderBy(desc(memoryVersions.at))),
    memoryVersion: (id: string) => Effect.orDie(db.select().from(memoryVersions).where(eq(memoryVersions.id, id)).pipe(Effect.map((r) => r[0]))),
    // What a chat learned, kept at once (no review queue; the chat shows it with Undo). A fact that corrects another
    // is a new active fact pointing at the old one (`replaces`), the old one forgotten: Undo (forgetting the new one)
    // brings the old one back. A skill's improvement is written onto the skill, its old text kept as a version.
    keep,
    // Undo of a correction: the fact it replaced comes back (when it's still only forgotten).
    restoreReplaced: (id: string) =>
      Effect.gen(function* () {
        const m = yield* memory(id)
        if (m?.replaces) yield* db.update(memories).set({ state: "active", confirmedAt: now() }).where(and(eq(memories.id, m.replaces), eq(memories.state, "forgotten")))
      }).pipe(Effect.orDie, Effect.asVoid),
    // Proposals left from when learning waited for review: kept as if learned now (a correction or an improvement
    // applied the same way). Runs at start; none are made any more.
    adoptPending: () =>
      Effect.gen(function* () {
        const rows = yield* db.select().from(memories).where(eq(memories.state, "pending"))
        for (const r of rows) {
          yield* db.delete(memories).where(eq(memories.id, r.id))
          yield* keep({ scope: r.scope, kind: r.kind, title: r.title, text: r.text, origin: r.origin, chatId: r.chatId, agentId: r.agentId, owner: r.owner, replaces: r.replaces, reason: r.reason }, "zorel")
        }
        return rows.length
      }).pipe(Effect.orDie),
    // An approved improvement: its text goes onto the skill it replaces (the old one becomes a version) and the
    // proposal itself goes away. Undefined when the skill it pointed at is gone.
    applyImprovement: (pendingId: string, by: string) =>
      Effect.gen(function* () {
        const p = yield* memory(pendingId)
        const target = p?.replaces ? yield* memory(p.replaces) : undefined
        if (!p || !target || target.state === "forgotten") return undefined
        const [{ keywords = "" } = {}] = yield* db.select({ keywords: memories.keywords }).from(memories).where(eq(memories.id, p.id))
        yield* db.delete(memories).where(eq(memories.id, p.id))
        const before = target
        yield* db.insert(memoryVersions).values({ id: crypto.randomUUID(), memoryId: target.id, title: before.title, text: before.text, by, at: now() })
        yield* db.update(memories).set({ title: p.title, text: p.text, keywords, normalized: normalize(p.text), confirmedAt: now() }).where(eq(memories.id, target.id))
        return yield* memory(target.id)
      }).pipe(Effect.orDie),
    // BM25 (FTS5) among active ones in the scopes, excluding those already in the prompt. Skills also match by title.
    searchMemories: (scopes: ReadonlyArray<string>, query: string, exclude: ReadonlyArray<string>, limit: number, kind: Memory["kind"] = "fact", owner = LOCAL_ACTOR.id, forAgent?: string | null) => {
      const match = ftsQuery(query)
      if (!match) return Effect.succeed([] as Memory[])
      return Effect.orDie(
        db
          .all<Row>(
            sql`SELECT memories.* FROM memory_index JOIN memories ON memories.id = memory_index.id
                WHERE memory_index MATCH ${match} AND ${eq(memories.state, "active")} AND ${eq(memories.kind, kind)}
                  AND ${heard(scopes, owner)} AND ${notInArray(memories.id, [...exclude])}${forAgent === undefined ? sql`` : sql` AND ${seenBy(forAgent)}`}
                ORDER BY bm25(memory_index) LIMIT ${limit}`
          )
          .pipe(Effect.map((r) => r.map(memoryRow)))
      )
    },

    // What was said in other chats of a project (or of chats without one), best match first, as an excerpt around the
    // matching words. The chat's own messages after `exclude.after` are left out (they are in the turn's window).
    recallMessages: (projectId: string | null, query: string, exclude: { chatId: string; after: number }, limit: number) => {
      const match = ftsQuery(query)
      if (!match) return Effect.succeed([] as Array<{ id: string; chatId: string; chatTitle: string; role: "user" | "assistant"; agentId: string | null; at: number; text: string }>)
      return Effect.orDie(
        db
          .all<{ id: string; chat_id: string; title: string; role: "user" | "assistant"; agent_id: string | null; at: number; text: string }>(
            sql`SELECT m.id, m.chat_id, c.title, m.role, m.agent_id, m.at, snippet(message_index, 1, '', '', '…', 32) AS text
                FROM message_index JOIN messages m ON m.id = message_index.id JOIN chats c ON c.id = m.chat_id
                WHERE message_index MATCH ${match} AND ${projectId ? sql`c.project_id = ${projectId}` : sql`c.project_id IS NULL`}
                  AND NOT (m.chat_id = ${exclude.chatId} AND m.at > ${exclude.after})
                ORDER BY bm25(message_index) LIMIT ${limit}`
          )
          .pipe(Effect.map((rows) => rows.map((r) => ({ id: r.id, chatId: r.chat_id, chatTitle: r.title, role: r.role, agentId: r.agent_id, at: r.at, text: r.text.slice(0, 300) }))))
      )
    },

    // ---------- MCP servers ----------
    mcpServers: () => Effect.orDie(db.select().from(mcpServers).orderBy(asc(mcpServers.createdAt)).pipe(Effect.map((r) => r.map(toMcpServer)))),
    mcpServer,
    // The enabled ones a chat sees: global + its project's.
    mcpServersFor: (projectId: string | null) =>
      Effect.orDie(
        db
          .select()
          .from(mcpServers)
          .where(and(eq(mcpServers.enabled, true), projectId ? or(isNull(mcpServers.projectId), eq(mcpServers.projectId, projectId)) : isNull(mcpServers.projectId)))
          .orderBy(asc(mcpServers.createdAt))
          .pipe(Effect.map((r) => r.map(toMcpServer)))
      ),
    createMcpServer: (input: Omit<McpServer, "id" | "enabled" | "createdAt">) =>
      Effect.gen(function* () {
        const s: McpServer = { id: crypto.randomUUID(), ...input, enabled: true, createdAt: now() }
        yield* db.insert(mcpServers).values({ ...s, args: JSON.stringify(s.args), envKeys: JSON.stringify(s.envKeys) })
        return s
      }).pipe(Effect.orDie),
    updateMcpServer: (
      id: string,
      input: {
        name?: string | undefined
        command?: string | undefined
        args?: ReadonlyArray<string> | undefined
        url?: string | undefined
        auth?: McpServer["auth"] | undefined
        mode?: McpServer["mode"] | undefined
        enabled?: boolean | undefined
        envKeys?: ReadonlyArray<string> | undefined
      }
    ) =>
      Effect.gen(function* () {
        const { envKeys, args, ...rest } = defined(input)
        const set = { ...rest, ...(args && { args: JSON.stringify(args) }), ...(envKeys && { envKeys: JSON.stringify(envKeys) }) }
        if (Object.keys(set).length) yield* db.update(mcpServers).set(set).where(eq(mcpServers.id, id))
        return yield* mcpServer(id)
      }).pipe(Effect.orDie),
    removeMcpServer: (id: string) => Effect.orDie(db.delete(mcpServers).where(eq(mcpServers.id, id)).pipe(Effect.asVoid)),

    // ---------- provider accounts ----------
    accounts: () => Effect.orDie(db.select().from(providerAccounts).orderBy(asc(providerAccounts.createdAt))),
    account: (id: string) => Effect.orDie(db.select().from(providerAccounts).where(eq(providerAccounts.id, id)).pipe(Effect.map(first))),
    // Creates it only if missing (default accounts are seeded on every boot).
    ensureAccount: (a: Omit<AccountRow, "createdAt" | "limitedUntil" | "usage">) =>
      Effect.orDie(db.insert(providerAccounts).values({ ...a, createdAt: now() }).onConflictDoNothing().pipe(Effect.asVoid)),
    updateAccount: (id: string, set: { label?: string; identity?: string | null; limitedUntil?: number | null; usage?: AccountUsage | null }) =>
      Effect.orDie(db.update(providerAccounts).set(defined(set)).where(eq(providerAccounts.id, id)).returning().pipe(Effect.map(first))),
    removeAccount: (id: string) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            // Agents and chats that used it fall back to the provider's default account.
            yield* tx.update(agents).set({ accountId: null }).where(eq(agents.accountId, id))
            yield* tx.update(chats).set({ accountId: null }).where(eq(chats.accountId, id))
            yield* tx.delete(providerAccounts).where(eq(providerAccounts.id, id))
          })
        )
      ),

    // ---------- turns (per-chat queue) ----------
    // What an id a request names belongs to (spec 014, visibility.ts): its chat, or its scope ("project:…", "agent:…",
    // "user") and owner, or the project of an agent. undefined: no such row (the handler answers "not found").
    refOf: (kind: RefKind, id: string): Effect.Effect<Ref | undefined> => Effect.orDie(REF_QUERIES[kind](id).pipe(Effect.map(first))),
    turnRow: (id: string) => Effect.orDie(db.select().from(turns).where(eq(turns.id, id)).pipe(Effect.map(first))),
    turnByClientId: (clientId: string) => Effect.orDie(db.select().from(turns).where(eq(turns.clientId, clientId)).pipe(Effect.map(first))),
    // route: the agent is picked (router.ts) when the turn starts; agentId is the fallback (the lead).
    retargetTurn: (id: string, to: { agentId: string; model: string; accountId: string | null; routeNote: string }) =>
      Effect.orDie(db.update(turns).set({ ...to, route: false, routeTeamId: null }).where(eq(turns.id, id)).returning().pipe(Effect.map((r) => r[0]!))),
    enqueueTurn: (input: { chatId: string; agentId: string | null; model: string; accountId?: string | null; clientId: string | null; depth: number; route?: boolean; routeTeamId?: string | null; outside?: boolean; personId?: string | null; roundOf?: string | null; taskId?: string | null }) =>
      Effect.orDie(db.insert(turns).values({ id: crypto.randomUUID(), ...input, state: "queued", createdAt: now() }).returning().pipe(Effect.map((r) => r[0]!))),
    addModelCalls: (rows: ReadonlyArray<Omit<typeof modelCalls.$inferInsert, "id">>) =>
      rows.length ? Effect.orDie(db.insert(modelCalls).values(rows.map((r) => ({ id: crypto.randomUUID(), ...r }))).pipe(Effect.asVoid)) : Effect.void,
    // A round's turns: the asker's and every teammate's that answered in it.
    roundTurns: (askerTurnId: string) => Effect.orDie(db.select().from(turns).where(or(eq(turns.id, askerTurnId), eq(turns.roundOf, askerTurnId)))),
    modelCallsOf: (turnIds: ReadonlyArray<string>) =>
      turnIds.length ? Effect.orDie(db.select().from(modelCalls).where(inArray(modelCalls.turnId, [...turnIds])).orderBy(asc(modelCalls.turnId), asc(modelCalls.seq))) : Effect.succeed([]),
    // ---------- the hand-off chain (runtime.ts chain) ----------
    chainOf: (chatId: string) =>
      Effect.orDie(db.select({ spent: chats.chainSpent, stall: chats.chainStall, since: chats.chainSince }).from(chats).where(eq(chats.id, chatId)).pipe(Effect.map((r) => r[0] ?? { spent: 0, stall: 0, since: 0 }))),
    // A chained turn: queued and counted against the chain's budget in one write.
    enqueueChained: (input: { chatId: string; agentId: string; model: string; accountId: string | null; depth: number; outside: boolean; personId: string | null; route?: boolean; routeTeamId?: string | null; roundOf?: string | null; taskId?: string | null }) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.update(chats).set({ chainSpent: sql`${chats.chainSpent} + 1` }).where(eq(chats.id, input.chatId))
            return (yield* tx.insert(turns).values({ id: crypto.randomUUID(), ...input, clientId: null, state: "queued", createdAt: now() }).returning())[0]!
          })
        )
      ),
    // New work in the chain (not in a round): the stall count starts again.
    chainProgress: (chatId: string) => Effect.orDie(db.update(chats).set({ chainStall: 0 }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
    // A round closed: no progress in it adds one to the stall count, progress clears it (one write: rounds closing
    // together never lose a count).
    chainRoundClosed: (chatId: string, progress: boolean) =>
      Effect.orDie(db.update(chats).set({ chainStall: progress ? 0 : sql`${chats.chainStall} + 1` }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
    // An agent's last n replies in a chat, oldest first.
    lastReplies: (chatId: string, agentId: string, n: number) =>
      Effect.orDie(
        db.select({ text: messages.text }).from(messages).where(and(eq(messages.chatId, chatId), eq(messages.agentId, agentId), eq(messages.role, "assistant"))).orderBy(desc(messages.at)).limit(n)
          .pipe(Effect.map((r) => r.map((x) => x.text).reverse()))
      ),
    // Your message: the chain's budget and stall count start again.
    chainReset: (chatId: string) => Effect.orDie(db.update(chats).set({ chainSpent: 0, chainStall: 0, chainSince: now() }).where(eq(chats.id, chatId)).pipe(Effect.asVoid)),
    openRound: (turnId: string) => Effect.orDie(db.update(turns).set({ roundState: "open" }).where(eq(turns.id, turnId)).pipe(Effect.asVoid)),
    coverRound: (turnId: string) => Effect.orDie(db.update(turns).set({ roundState: "covered" }).where(and(eq(turns.id, turnId), eq(turns.roundState, "open"))).pipe(Effect.asVoid)),
    roundProgress: (turnId: string) => Effect.orDie(db.update(turns).set({ roundProgress: true }).where(eq(turns.id, turnId)).pipe(Effect.asVoid)),
    // The round's teammates still to answer (queued or running), other than `except`.
    roundPending: (turnId: string, except: string) =>
      Effect.orDie(db.select({ agentId: turns.agentId }).from(turns).where(and(eq(turns.roundOf, turnId), ne(turns.id, except), inArray(turns.state, ["queued", "running"])))),
    // Closes a round once: of turns ending together, one wins. covered: a teammate already called the asker back.
    closeRound: (turnId: string) =>
      Effect.orDie(
        Effect.gen(function* () {
          for (const state of ["open", "covered"] as const) {
            const hit = first(yield* db.update(turns).set({ roundState: "closed" }).where(and(eq(turns.id, turnId), eq(turns.roundState, state))).returning())
            if (hit) return { covered: state === "covered", progress: hit.roundProgress }
          }
          return undefined
        })
      ),
    // The rounds of a chat still waiting on teammates: the asker and who it waits for.
    openRounds: (chatId: string) =>
      Effect.orDie(
        Effect.gen(function* () {
          const askers = yield* db.select({ id: turns.id, agentId: turns.agentId }).from(turns).where(and(eq(turns.chatId, chatId), inArray(turns.roundState, ["open", "covered"])))
          if (!askers.length) return []
          const on = yield* db.select({ roundOf: turns.roundOf, agentId: turns.agentId }).from(turns).where(and(inArray(turns.roundOf, askers.map((a) => a.id)), inArray(turns.state, ["queued", "running"])))
          return askers.flatMap((a) => {
            const ids = on.filter((t) => t.roundOf === a.id && t.agentId).map((t) => t.agentId!)
            return a.agentId && ids.length ? [{ agentId: a.agentId, on: ids }] : []
          })
        })
      ),
    // ---------- who sees what (spec 014) ----------
    // A chat's owner and project, for the visibility checks (not part of the Chat contract: the server decides).
    // What decides who sees a chat (visibility.ts): its project, its creator, and for a shared channel its people.
    chatAccess: (id: string) =>
      Effect.orDie(
        Effect.gen(function* () {
          const c = first(yield* db.select({ id: chats.id, projectId: chats.projectId, ownerId: chats.ownerId, visibility: chats.visibility }).from(chats).where(eq(chats.id, id)))
          if (!c) return undefined
          const people = yield* db.select({ personId: chatPeople.personId, role: chatPeople.role }).from(chatPeople).where(eq(chatPeople.chatId, id))
          return { ...c, people }
        })
      ),
    chatAccessAll: () =>
      Effect.orDie(
        Effect.gen(function* () {
          const rows = yield* db.select({ id: chats.id, projectId: chats.projectId, ownerId: chats.ownerId, visibility: chats.visibility }).from(chats)
          const people = yield* db.select({ chatId: chatPeople.chatId, personId: chatPeople.personId, role: chatPeople.role }).from(chatPeople)
          return rows.map((c) => ({ ...c, people: people.filter((p) => p.chatId === c.id).map(({ personId, role }) => ({ personId, role })) }))
        })
      ),
    // Spec 030: a channel's whole list of people (setPeople derives its visibility).
    setChatPeople: (chatId: string, people: ReadonlyArray<{ personId: string; role: "owner" | "member" }>) =>
      Effect.orDie(
        Effect.gen(function* () {
          const row = first(yield* db.select({ ownerId: chats.ownerId }).from(chats).where(eq(chats.id, chatId)))
          if (row) yield* db.transaction((tx) => setPeople(tx, chatId, row.ownerId, people))
        })
      ),
    projectsOf: (personId: string) => Effect.orDie(db.select({ projectId: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.personId, personId)).pipe(Effect.map((r) => r.map((x) => x.projectId)))),
    // What a chat runs next: your own messages (depth 0) before the replies that agents handed to one another (depth > 0),
    // each group in order of arrival. A message of yours never waits behind a chain it didn't start.
    // A chat's queued turns in the order they start: a person's messages before hand-offs, oldest first.
    queuedTurns: (chatId: string) =>
      Effect.orDie(db.select().from(turns).where(and(eq(turns.chatId, chatId), eq(turns.state, "queued"))).orderBy(asc(sql`${turns.depth} > 0`), asc(turns.createdAt))),
    turnsIn: (state: TurnRow["state"]) => Effect.orDie(db.select().from(turns).where(eq(turns.state, state)).orderBy(asc(turns.createdAt))),
    activeTurns: (chatId: string) =>
      Effect.orDie(db.select().from(turns).where(and(eq(turns.chatId, chatId), inArray(turns.state, ["queued", "running"]))).orderBy(asc(turns.createdAt)).pipe(Effect.map((r) => r.map(toTurn)))),
    startTurn: (id: string) =>
      Effect.orDie(db.update(turns).set({ state: "running", startedAt: now() }).where(eq(turns.id, id)).returning().pipe(Effect.map((r) => r[0]!))),
    markFirstToken: (id: string) => Effect.orDie(db.update(turns).set({ firstTokenAt: now() }).where(and(eq(turns.id, id), isNull(turns.firstTokenAt))).pipe(Effect.asVoid)),
    savePartial: (id: string, partialText: string) => Effect.orDie(db.update(turns).set({ partialText }).where(eq(turns.id, id)).pipe(Effect.asVoid)),
    finishTurn: (id: string, end: { state: "completed" | "failed" | "interrupted"; error: string | null; messageId: string | null; usage?: { inputTokens: number; outputTokens: number; cachedTokens?: number }; cost?: number | null; route?: { model: string; accountId: string | null; switches: ReadonlyArray<Switch> }; trees?: { treeBefore: string; treeAfter: string } }) =>
      Effect.orDie(
        db
          .update(turns)
          .set({ state: end.state, error: end.error, messageId: end.messageId, endedAt: now(), ...(end.route && end.route), ...(end.trees && end.trees), ...(end.cost !== undefined && { cost: end.cost }), ...(end.usage && { inputTokens: end.usage.inputTokens, outputTokens: end.usage.outputTokens, cachedTokens: end.usage.cachedTokens ?? 0 }) })
          .where(eq(turns.id, id))
          .returning()
          .pipe(Effect.map((r) => toTurn(r[0]!)))
      ),
    toTurn: (r: TurnRow) => toTurn(r),

    // ---------- steps ----------
    addStep: (input: Omit<WorkStep, "id" | "startedAt" | "durationMs" | "changes" | "output" | "detail"> & { changes?: ReadonlyArray<FileChange>; detail?: string }) =>
      Effect.gen(function* () {
        const step: WorkStep = { id: crypto.randomUUID(), startedAt: now(), durationMs: null, output: "", ...input, detail: input.detail ?? "", changes: input.changes ?? [] }
        yield* db.insert(steps).values({ ...step, files: JSON.stringify(step.files), changes: JSON.stringify(step.changes) })
        return step
      }).pipe(Effect.orDie),
    finishStep: (step: WorkStep, end: { status: WorkStep["status"]; output?: string; changes?: ReadonlyArray<FileChange> }) =>
      Effect.gen(function* () {
        const done: WorkStep = { ...step, status: end.status, output: end.output ?? step.output, changes: end.changes ?? step.changes, durationMs: end.status === "waiting" ? null : now() - step.startedAt }
        yield* db.update(steps).set({ status: done.status, output: done.output, changes: JSON.stringify(done.changes), durationMs: done.durationMs }).where(eq(steps.id, step.id))
        return done
      }).pipe(Effect.orDie),
    // Commands the agents ran in a chat (terminal panel), oldest first.
    runsOf: (chatId: string, limit = 200) =>
      Effect.orDie(
        db
          .select({ step: steps })
          .from(steps)
          .innerJoin(turns, eq(turns.id, steps.turnId))
          .where(and(eq(turns.chatId, chatId), eq(steps.kind, "run")))
          .orderBy(desc(steps.startedAt))
          .limit(limit)
          .pipe(Effect.map((r) => r.map((x) => toStep(x.step)).reverse()))
      ),
    // The chat's first workspace checkpoint (marks "what this conversation changed" in the file tree).
    firstTree: (chatId: string) =>
      Effect.orDie(
        db.select({ tree: turns.treeBefore }).from(turns).where(and(eq(turns.chatId, chatId), sql`${turns.treeBefore} is not null`)).orderBy(asc(turns.createdAt)).limit(1).pipe(Effect.map((r) => r[0]?.tree ?? null))
      ),
    markReverted: (turnId: string) => Effect.orDie(db.update(messages).set({ revertedAt: now() }).where(eq(messages.turnId, turnId)).pipe(Effect.asVoid)),
    stepsOf: (turnIds: ReadonlyArray<string>) =>
      Effect.orDie(db.select().from(steps).where(inArray(steps.turnId, [...turnIds])).orderBy(asc(steps.startedAt)).pipe(Effect.map((r) => r.map(toStep)))),

    // ---------- approvals ----------
    addApproval: (input: NewApproval) =>
      Effect.gen(function* () {
        const [row] = yield* db.insert(approvals).values({ id: crypto.randomUUID(), createdAt: now(), ...input }).returning()
        return toApproval(row!)
      }).pipe(Effect.orDie),
    // Only closes an open one: returns undefined if already decided or missing.
    resolveApproval: (id: string, outcome: ApprovalOutcome, reason: string | null, by: "user" | "rule" | "expiry") =>
      Effect.orDie(
        db
          .update(approvals)
          .set({ outcome, reason, decidedBy: by, decidedAt: now() })
          .where(and(eq(approvals.id, id), isNull(approvals.outcome)))
          .returning()
          .pipe(Effect.map((r) => (r[0] ? toApproval(r[0]) : undefined)))
      ),
    // With who started each turn (spec 030): in a shared channel only that person decides.
    openApprovals: (chatId?: string) =>
      Effect.orDie(
        db
          .select({ a: approvals, personId: turns.personId })
          .from(approvals)
          .leftJoin(turns, eq(turns.id, approvals.turnId))
          .where(chatId ? and(isNull(approvals.outcome), eq(approvals.chatId, chatId)) : isNull(approvals.outcome))
          .orderBy(asc(approvals.createdAt))
          .pipe(Effect.map((r) => r.map(({ a, personId }) => ({ ...toApproval(a), personId: personId ?? null }))))
      ),
    setApprovalDecider: (id: string, personId: string) => Effect.orDie(db.update(approvals).set({ decidedByPerson: personId }).where(eq(approvals.id, id)).pipe(Effect.asVoid)),
    // The cards that ended unanswered since `since` (the Pendências keep them a day: "Expired at 14:05, nothing was done").
    expiredApprovals: (since: number) =>
      Effect.orDie(
        db
          .select()
          .from(approvals)
          .where(and(eq(approvals.outcome, "expired"), gte(approvals.decidedAt, since)))
          .orderBy(desc(approvals.decidedAt))
          .pipe(Effect.map((r) => r.map(toApproval)))
      ),

    // The most expensive finished turns since `since`, with their chat.
    topTurns: (since: number, limit = 10) =>
      Effect.orDie(
        db
          .select({
            turnId: turns.id, chatId: turns.chatId, chatTitle: chats.title, agentId: turns.agentId, model: turns.model, accountId: turns.accountId,
            inputTokens: turns.inputTokens, outputTokens: turns.outputTokens, cost: turns.cost, at: turns.createdAt
          })
          .from(turns)
          .innerJoin(chats, eq(chats.id, turns.chatId))
          .where(and(gt(turns.createdAt, since), sql`${turns.cost} > 0`))
          .orderBy(desc(turns.cost))
          .limit(limit)
      ),

    // Messages per chat (Storage).
    messageCounts: () =>
      Effect.orDie(
        db
          .select({ chatId: messages.chatId, n: sql<number>`count(*)` })
          .from(messages)
          .groupBy(messages.chatId)
          .pipe(Effect.map((rows) => new Map(rows.map((r) => [r.chatId, Number(r.n)]))))
      ),

    // ---------- audit log ----------
    addAudit: (row: typeof auditEvents.$inferInsert) => Effect.orDie(db.insert(auditEvents).values(row)),
    // Newest first; within the same millisecond, the last inserted first. Narrowed by action prefixes (a kind of
    // change), words (in the target, the action or the changes) and a span of time; one page plus the total.
    auditLog: (f: { prefixes?: ReadonlyArray<string> | undefined; q?: string | undefined; from?: number | undefined; to?: number | undefined; limit: number; offset: number }) => {
      const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      const where = and(
        f.prefixes?.length ? or(...f.prefixes.map((p) => sql`${auditEvents.action} like ${`${p}.%`}`)) : undefined,
        f.q
          ? or(sql`${auditEvents.targetName} like ${like(f.q)} escape '\\'`, sql`${auditEvents.action} like ${like(f.q)} escape '\\'`, sql`${auditEvents.changes} like ${like(f.q)} escape '\\'`)
          : undefined,
        f.from !== undefined ? sql`${auditEvents.at} >= ${f.from}` : undefined,
        f.to !== undefined ? sql`${auditEvents.at} < ${f.to}` : undefined
      )
      return Effect.orDie(
        Effect.all({
          rows: db.select().from(auditEvents).where(where).orderBy(desc(auditEvents.at), sql`rowid desc`).limit(f.limit).offset(f.offset),
          total: db.select({ n: sql<number>`count(*)` }).from(auditEvents).where(where).pipe(Effect.map((r) => Number(r[0]?.n ?? 0)))
        })
      )
    },

    // ---------- preferences ----------
    preference: (key: string) => Effect.orDie(db.select().from(preferences).where(eq(preferences.key, key)).pipe(Effect.map((r) => r[0]?.value))),
    setPreference: (key: string, value: string) =>
      Effect.orDie(db.insert(preferences).values({ key, value }).onConflictDoUpdate({ target: preferences.key, set: { value } }).pipe(Effect.asVoid)),

    // ---------- usage ----------
    // Finished turns since `since`, summed per UTC day, project, agent, model and account.
    usage: (since: number) => {
      const day = sql<number>`(${turns.createdAt} / 86400000) * 86400000`
      return Effect.orDie(
        db
          .select({
            day,
            projectId: chats.projectId,
            agentId: turns.agentId,
            model: turns.model,
            accountId: turns.accountId,
            turns: sql<number>`count(*)`,
            inputTokens: sql<number>`sum(${turns.inputTokens})`,
            outputTokens: sql<number>`sum(${turns.outputTokens})`,
            cachedTokens: sql<number>`sum(${turns.cachedTokens})`,
            durationMs: sql<number>`coalesce(sum(${turns.endedAt} - ${turns.startedAt}), 0)`,
            cost: sql<number | null>`sum(${turns.cost})`
          })
          .from(turns)
          .innerJoin(chats, eq(chats.id, turns.chatId))
          .where(and(gt(turns.createdAt, since), inArray(turns.state, ["completed", "failed", "interrupted"])))
          .groupBy(day, chats.projectId, turns.agentId, turns.model, turns.accountId)
          .orderBy(asc(day))
      )
    }
  }
}

export type RefKind = "turns" | "approvals" | "routines" | "memories" | "pages" | "agents" | "tasks"
export type Ref = { chatId?: string | null; scope?: string; owner?: string; projectId?: string | null }
export type Repository = ReturnType<typeof repository>

// Opens the database: adopt/backup (sync), enables foreign keys and applies pending migrations.
const openDb = Effect.gen(function* () {
  const db = yield* makeDb
  yield* db.run(sql`PRAGMA foreign_keys = ON`)
  yield* migrate(db, { migrationsFolder: migrationsDir() })
  return db
})

export class Store extends Context.Service<Store, Repository>()("Store") {
  // pagesDir: where knowledge pages live as Markdown files (none: rows only, as in the tests).
  static layer = (path: string, pagesDir?: string) =>
    Layer.effect(Store, Effect.map(Effect.orDie(openDb), (db) => repository(db, pagesDir))).pipe(
      Layer.provide(Layer.orDie(Layer.suspend(() => {
        prepare(path) // MVP database: backup and adoption before SqliteClient opens the file
        return SqliteClient.layer({ filename: path })
      })))
    )
}

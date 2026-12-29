// What several repository sections share: the db handle and the helpers that read or write across tables.
import { type Agent, type Chat, type Memory, PREVIEW_CHARS } from "@zorel/contracts"
import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm"
import { LOCAL_ACTOR } from "#server/access/access"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { Effect, Semaphore } from "effect"
import { fileTitle, hashOf, pageText, removeFile, slugOf, writeAtomic } from "#server/memory/page-files"
import { agents, agentTeamMembers, agentVersions, entities, memoryVersions, pages, pageVersions, routines, approvals, attachments, chatMembers, chatPeople, chats, mcpServers, memories, messages, projects, turns, tasks } from "../schema"
import { agentColumns, profileOf, now, toMessage, toMcpServer, toMemory, type Db, type PageRow, type RefKind, type Ref } from "./shared"
import { normalize, canonical, sameName } from "#server/lib/text"

/** What a fact said again does: confirm the active one, refuse, bring a forgotten one back, or insert a new one. */
type Learn = "confirm" | "refuse" | "restore" | "insert"
/** The learning table, by the state of the fact that holds the same text. Automatic learning never brings back what the person forgot. */
const LEARN_ON_SAID: Partial<Record<Memory["state"], (origin: Memory["origin"]) => Learn>> = {
  active: () => "confirm",
  forgotten: (origin) => (origin === "auto" ? "refuse" : "restore"),
  pending: (origin) => (origin === "auto" ? "insert" : "restore"), // said by the person: no review left to wait for
}

export const core = (db: Db, pagesDir?: string) => {
  const first = <A>(rows: ReadonlyArray<A>) => rows[0]
  const REF_QUERIES: Record<RefKind, (id: string) => Effect.Effect<ReadonlyArray<Ref>, unknown>> = {
    turns: (id) => db.select({ chatId: turns.chatId }).from(turns).where(eq(turns.id, id)),
    approvals: (id) => db.select({ chatId: approvals.chatId }).from(approvals).where(eq(approvals.id, id)),
    routines: (id) => db.select({ chatId: routines.chatId }).from(routines).where(eq(routines.id, id)),
    memories: (id) => db.select({ scope: memories.scope, owner: memories.owner }).from(memories).where(eq(memories.id, id)),
    pages: (id) => db.select({ scope: pages.scope }).from(pages).where(eq(pages.id, id)),
    agents: (id) => db.select({ chatId: sql<null>`null` }).from(agents).where(eq(agents.id, id)), // workspace-wide (spec 041)
    tasks: (id) => db.select({ chatId: tasks.chatId }).from(tasks).where(eq(tasks.id, id))
  }

  // ---------- knowledge pages as files (page-files.ts) ----------
  // With a folder, every page is also its Markdown file, written through here (the file is the truth; the row
  // indexes it). Without one (tests in memory), only rows.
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
      return rows.map(({ hidden: _hidden, taskOf: _taskOf, taskBy: _taskBy, taskQuestion: _taskQuestion, taskTurn: _taskTurn, taskReport: _taskReport, ...c }): Chat => {
        const l = last.find((m) => m.chatId === c.id)
        return {
          ...c,
          agentIds: ms.filter((m) => m.chatId === c.id).map((m) => m.agentId),
          people: people.filter((p) => p.chatId === c.id).map((p) => ({ personId: p.personId, role: p.role })),
          preview: l ? l.text.replace(/^> [^\n]+\n\n/, "").replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS) || null : null,
          // (without the message it quotes, when it answers one)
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
  const agent = (id: string): Effect.Effect<Agent | undefined> => Effect.orDie(db.select(agentColumns).from(agents).where(eq(agents.id, id)).pipe(Effect.map(first)))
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
      // Said again in other small words: the fact of the same scope and owner that holds the text answers (LEARN_ON_SAID).
      // Taught again by the person ("Ensinar"), a forgotten one comes back as it was, the same as "Restaurar": its row
      // holds the text (unique per scope), so a second row could not be inserted anyway.
      // ponytail: scans the scope's facts (forgotten ones are never purged, so it grows with them); add an indexed canonical column past ~10k per scope.
      if (m.kind === "fact") {
        const key = canonical(m.text)
        const rows = yield* db.select({ id: memories.id, text: memories.text, state: memories.state }).from(memories).where(and(eq(memories.scope, m.scope), eq(memories.owner, owner), eq(memories.kind, "fact")))
        // Legacy data could hold rows in different states with the same canonical text: the active one answers first, then the forgotten.
        const matches = rows.filter((r) => canonical(r.text) === key)
        const held = matches.find((r) => r.state === "active") ?? matches.find((r) => r.state === "forgotten") ?? matches[0]
        const learn: Learn = held ? (LEARN_ON_SAID[held.state]?.(m.origin) ?? "insert") : "insert"
        if (held && learn === "confirm") {
          yield* db.update(memories).set({ confirmedAt: at }).where(eq(memories.id, held.id))
          return undefined
        }
        if (learn === "refuse") return undefined
        if (held && learn === "restore") {
          yield* db.update(memories).set({ state: "active", confirmedAt: at, reason: null }).where(eq(memories.id, held.id))
          return yield* memory(held.id)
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

  return { db, pagesDir, first, REF_QUERIES, pageLock, pathOf, nameOf, folderOf, fileTaken, writePageFile, removePageFiles, addPageVersion, findEntity, scopeOfFile, withMembers, chat, setMembers, setPeople, setTeamMembers, withFiles, memory, mcpServer, project, agent, addVersion, addMemory, keep }
}
export type Core = ReturnType<typeof core>

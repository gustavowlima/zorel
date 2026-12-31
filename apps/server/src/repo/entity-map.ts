import type { Memory } from "@zorel/contracts"
import { and, asc, desc, eq, gt, inArray, lt, ne, notInArray, or, sql } from "drizzle-orm"
import { LOCAL_ACTOR } from "#server/access/access"
import { join } from "node:path"
import { Effect } from "effect"
import type { EntityType, Mapped } from "#server/memory/context"
import { agents, entities, entityLinks, memoryEntities, memoryVersions, relations, chats, memories, messages } from "../schema"
import { now, toMemory, seenBy, memoryRow, heard, defined, type Row } from "./shared"
import { normalize, twins, ftsQuery } from "#server/lib/text"
import type { Core } from "./core"
import { contactChats } from "./whatsapp"

export const entityMapRepo = ({ db, first, findEntity, chat, memory, project, agent, addMemory, keep }: Core) => ({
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
  // matching words, only from `chatIds` (the chats its readers may see). The chat's own messages after `exclude.after` are left out (they are in the turn's window),
  // and so is what a WhatsApp contact's chat holds: a stranger's words would come back as the user's (spec 065).
  recallMessages: (projectId: string | null, query: string, exclude: { chatId: string; after: number }, limit: number, chatIds?: ReadonlyArray<string>) => {
    const match = ftsQuery(query)
    if (!match) return Effect.succeed([] as Array<{ id: string; chatId: string; chatTitle: string; role: "user" | "assistant"; agentId: string | null; at: number; text: string }>)
    return Effect.orDie(
      db
        .all<{ id: string; chat_id: string; title: string; role: "user" | "assistant"; agent_id: string | null; at: number; text: string }>(
          sql`SELECT m.id, m.chat_id, c.title, m.role, m.agent_id, m.at, snippet(message_index, 1, '', '', '…', 32) AS text
              FROM message_index JOIN messages m ON m.id = message_index.id JOIN chats c ON c.id = m.chat_id
              WHERE message_index MATCH ${match} AND ${projectId ? sql`c.project_id = ${projectId}` : sql`c.project_id IS NULL`}
                ${chatIds ? sql`AND m.chat_id IN (SELECT value FROM json_each(${JSON.stringify(chatIds)}))` : sql``}
                AND NOT (m.chat_id = ${exclude.chatId} AND m.at > ${exclude.after})
                AND m.chat_id NOT IN (${contactChats})
              ORDER BY bm25(message_index) LIMIT ${limit}`
        )
        .pipe(Effect.map((rows) => rows.map((r) => ({ id: r.id, chatId: r.chat_id, chatTitle: r.title, role: r.role, agentId: r.agent_id, at: r.at, text: r.text.slice(0, 300) }))))
    )
  }
})

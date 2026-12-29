import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { hashOf, markdownFiles, parsePageText, readText, titleOfFile } from "#server/memory/page-files"
import { pages, pageVersions } from "../schema"
import { now } from "./shared"
import { ftsQuery } from "#server/lib/text"
import type { Core } from "./core"

export const pagesRepo = ({ db, pagesDir, first, pageLock, pathOf, writePageFile, removePageFiles, addPageVersion, scopeOfFile }: Core) => ({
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
    scopes.length ? Effect.orDie(db.select({ id: pages.id, scope: pages.scope, title: pages.title, body: pages.body, updatedAt: pages.updatedAt }).from(pages).where(and(eq(pages.pinned, true), inArray(pages.scope, [...scopes]))).orderBy(asc(pages.createdAt))) : Effect.succeed([])
})

import { type Project } from "@zorel/contracts"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { Effect } from "effect"
import { agents, entities, pages, chats, memories, projects } from "../schema.ts"
import { now, defined } from "./shared.ts"
import type { Core } from "./core.ts"

export const projectsRepo = ({ db, first, pageLock, removePageFiles, project, agent }: Core) => ({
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
    )
})

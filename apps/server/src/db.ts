// Local database: SQLite via Drizzle over Effect's SqliteClient (D9). Every method returns an Effect;
// a database error is a defect (Effect.orDie): the caller can do nothing but fail the request.
import { SqliteClient } from "@effect/sql-sqlite-bun"
import { sql } from "drizzle-orm"
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator"
import { Context, Effect, Layer } from "effect"
import { migrationsDir, prepare } from "./migrate"
import { type Db, makeDb } from "./repo/shared"
import { core } from "./repo/core"
import { projectsRepo } from "./repo/projects"
import { agentsRepo } from "./repo/agents"
import { teamsRepo } from "./repo/teams"
import { pagesRepo } from "./repo/pages"
import { routinesRepo } from "./repo/routines"
import { chatsRepo } from "./repo/chats"
import { signalsRepo } from "./repo/signals"
import { meetingsRepo } from "./repo/meetings"
import { tasksRepo } from "./repo/tasks"
import { messagesRepo } from "./repo/messages"
import { memoriesRepo } from "./repo/memories"
import { entityMapRepo } from "./repo/entity-map"
import { mcpRepo } from "./repo/mcp"
import { accountsRepo } from "./repo/accounts"
import { turnsRepo } from "./repo/turns"
import { visibilityRepo } from "./repo/visibility"
import { stepsRepo } from "./repo/steps"
import { auditRepo } from "./repo/audit"
import { programsRepo } from "./repo/programs"
import { vaultRepo } from "./repo/vault"
import { waitsRepo } from "./repo/waits"
import { whatsappRepo } from "./repo/whatsapp"
import { artifactsRepo } from "./artifacts/repo"
import { foldersRepo } from "./artifacts/folders-repo"
import { commentsRepo } from "./artifacts/comments/repo"
import { liveRepo } from "./live/repo"

export { canonical, ftsQuery, handleFromName, normalize, sameName, STOPWORDS, twins } from "./lib/text"
export { profileOf, type AccountRow, type NewApproval, type Ref, type RefKind, type RoutineRow, type RunRow, type StepRow, type TurnRow } from "./repo/shared"

// One store, assembled from one module per section (repo/); each gets the db handle and the shared helpers.
export const repository = (db: Db, pagesDir?: string) => {
  const d = core(db, pagesDir)
  return {
    // Everything `e` does through this store in one transaction (the SQL client keeps the fiber on the transaction's
    // connection): it all lands, or a defect rolls it all back (spec 023's import).
    atomically: <A, R>(e: Effect.Effect<A, never, R>) => Effect.orDie(db.transaction(() => e)),
    ...projectsRepo(d),
    ...agentsRepo(d),
    ...teamsRepo(d),
    ...pagesRepo(d),
    ...routinesRepo(d),
    ...chatsRepo(d),
    ...signalsRepo(d),
    ...meetingsRepo(d),
    ...tasksRepo(d),
    ...messagesRepo(d),
    ...memoriesRepo(d),
    ...entityMapRepo(d),
    ...mcpRepo(d),
    ...accountsRepo(d),
    ...turnsRepo(d),
    ...visibilityRepo(d),
    ...stepsRepo(d),
    ...auditRepo(d),
    ...vaultRepo(d),
    ...programsRepo(d),
    ...waitsRepo(d),
    ...whatsappRepo(d),
    ...artifactsRepo(d),
    ...foldersRepo(d),
    ...commentsRepo(d),
    ...liveRepo(d),
  }
}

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

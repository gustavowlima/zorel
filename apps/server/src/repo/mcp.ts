import type { McpServer } from "@zorel/contracts"
import { tellApart } from "@zorel/contracts/connector-name"
import { and, asc, eq, isNull, or } from "drizzle-orm"
import { Effect } from "effect"
import { mcpServers } from "../schema"
import { now, toMcpServer, defined } from "./shared"
import type { Core } from "./core"

// A connector is the team's (`ownerId` null) or one person's. The reads a person's request or turn makes ask for the
// person: there is no way to list connectors without saying whose, so a forgotten owner is a type error. What truly
// needs every row (the keychain preload, an export of the team's, a member leaving) says so in its name: `unscoped…`.
const ownedBy = (personId: string) => or(isNull(mcpServers.ownerId), eq(mcpServers.ownerId, personId))

export const mcpRepo = ({ db, chat, mcpServer, project }: Core) => ({
  // ---------- MCP servers ----------
  /** EVERY connector, whoever's: only for work that is not on behalf of a person (see connections.ts for the rest). */
  unscopedMcpServers: () => Effect.orDie(db.select().from(mcpServers).orderBy(asc(mcpServers.createdAt)).pipe(Effect.map((r) => r.map(toMcpServer)))),
  /** One connector by id, whoever's it is: never straight from a request (use `mcpServerOf`). */
  unscopedMcpServer: mcpServer,
  /** The connectors a person may use: the team's and their own. */
  mcpServersOf: (personId: string) => Effect.orDie(db.select().from(mcpServers).where(ownedBy(personId)).orderBy(asc(mcpServers.createdAt)).pipe(Effect.map((r) => r.map(toMcpServer)))),
  /** One connector, only if the person may use it: another person's reads as missing. */
  mcpServerOf: (id: string, personId: string) =>
    Effect.orDie(db.select().from(mcpServers).where(and(eq(mcpServers.id, id), ownedBy(personId))).pipe(Effect.map((r) => (r[0] ? toMcpServer(r[0]) : undefined)))),
  // The enabled ones a chat sees for a person: the team's and theirs, global + its project's. Two with one name say whose each is.
  mcpServersFor: (projectId: string | null, personId: string) =>
    Effect.orDie(
      db
        .select()
        .from(mcpServers)
        .where(and(eq(mcpServers.enabled, true), ownedBy(personId), projectId ? or(isNull(mcpServers.projectId), eq(mcpServers.projectId, projectId)) : isNull(mcpServers.projectId)))
        .orderBy(asc(mcpServers.createdAt))
        .pipe(Effect.map((r) => tellApart(r.map(toMcpServer))))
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
  /** The connectors a person made, for when they leave: their sign-ins go with them. */
  removeMcpServersOf: (personId: string) =>
    Effect.gen(function* () {
      const mine = (yield* Effect.orDie(db.select({ id: mcpServers.id }).from(mcpServers).where(eq(mcpServers.ownerId, personId)))).map((r) => r.id)
      if (mine.length) yield* Effect.orDie(db.delete(mcpServers).where(eq(mcpServers.ownerId, personId)))
      return mine
    }),
  removeMcpServer: (id: string) => Effect.orDie(db.delete(mcpServers).where(eq(mcpServers.id, id)).pipe(Effect.asVoid))
})

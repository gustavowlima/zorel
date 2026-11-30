import { type McpServer } from "@zorel/contracts"
import { and, asc, eq, isNull, or } from "drizzle-orm"
import { Effect } from "effect"
import { mcpServers } from "../schema.ts"
import { now, toMcpServer, defined } from "./shared.ts"
import type { Core } from "./core.ts"

export const mcpRepo = ({ db, chat, mcpServer, project }: Core) => ({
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
  removeMcpServer: (id: string) => Effect.orDie(db.delete(mcpServers).where(eq(mcpServers.id, id)).pipe(Effect.asVoid))
})

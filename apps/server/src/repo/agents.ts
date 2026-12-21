import { type Access, type Agent, type AgentPermissions, DEFAULT_PERMISSIONS, type Effort, type FailoverTarget } from "@zorel/contracts"
import type { BudgetPeriod } from "@zorel/contracts/budget"
import { asc, eq, sql } from "drizzle-orm"
import { Effect } from "effect"
import { agents, agentVersions } from "../schema"
import { agentColumns, profileOf, now, defined } from "./shared"
import type { Core } from "./core"

export const agentsRepo = ({ db, first, memory, agent, addVersion }: Core) => ({
  // ---------- agents ----------
  agents: (): Effect.Effect<Agent[]> => Effect.orDie(db.select(agentColumns).from(agents).orderBy(asc(agents.createdAt))),
  agent,
  createAgent: (input: { name: string; title?: string | undefined; description?: string | undefined; instructions: string; model: string; accountId?: string | null | undefined; effort?: Effort | null | undefined; failover?: ReadonlyArray<FailoverTarget> | undefined; access?: Access | undefined; permissions?: AgentPermissions | undefined; builtin?: "installer" | "meetings" | undefined; memory?: Agent["memory"] | undefined; knowledge?: Agent["knowledge"] | undefined; color?: string | null | undefined }, by = "you") =>
    Effect.gen(function* () {
      const a: Agent & { builtin: "installer" | "meetings" | null } = { id: crypto.randomUUID(), archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, ...input, title: input.title ?? "", description: input.description ?? "", accountId: input.accountId ?? null, effort: input.effort ?? null, failover: input.failover ?? [], access: input.access ?? "workspace", permissions: input.permissions ?? DEFAULT_PERMISSIONS, builtin: input.builtin ?? null, memory: input.memory ?? "ask", knowledge: input.knowledge ?? "write", color: input.color ?? null, createdAt: now() }
      yield* db.insert(agents).values(a)
      yield* addVersion(a, by)
      return a
    }).pipe(Effect.orDie),
  updateAgent: (id: string, input: { name?: string | undefined; title?: string | undefined; description?: string | undefined; instructions?: string | undefined; model?: string | undefined; accountId?: string | null | undefined; effort?: Effort | null | undefined; failover?: ReadonlyArray<FailoverTarget> | undefined; access?: Access | undefined; permissions?: AgentPermissions | undefined; archivedAt?: number | null | undefined; tokenBudget?: number | null | undefined; budgetPeriod?: BudgetPeriod | undefined; replyTokens?: number | null | undefined; memory?: Agent["memory"] | undefined; knowledge?: Agent["knowledge"] | undefined; color?: string | null | undefined }, by = "you") =>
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
    }).pipe(Effect.orDie)
})

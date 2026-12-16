import { type AgentTeam, PREVIEW_CHARS, type Step } from "@zorel/contracts"
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm"
import { Effect } from "effect"
import { agents, agentTeamMembers, agentTeams, agentVersions, pages, routineRuns, routines, memories, messages, projects, steps, turns } from "../schema.ts"
import { now } from "./shared.ts"
import { handleFromName } from "../text.ts"
import type { Core } from "./core.ts"

export const teamsRepo = ({ db, first, pageLock, removePageFiles, setTeamMembers, agent, keep }: Core) => ({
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
  // The tokens (input + output) an agent's turns used since a time (its budget period's start, see runtime/budget.ts).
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
  // An agent's runs in `chatIds` (the chats the reader sees), newest first (the last `limit`): the turn, and its reply's steps and first words.
  agentRuns: (agentId: string, chatIds: ReadonlyArray<string>, limit = 200) =>
    Effect.orDie(
      db
        .select({ t: turns, steps: messages.steps, text: messages.text })
        .from(turns)
        .leftJoin(messages, eq(messages.id, turns.messageId))
        .where(and(eq(turns.agentId, agentId), ne(turns.state, "queued"), sql`${turns.chatId} IN (SELECT value FROM json_each(${JSON.stringify(chatIds)}))`))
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
    )
})

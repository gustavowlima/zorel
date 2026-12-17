// The engine's usage endpoints (spec 036 phase 2): the days the agents used, the most expensive replies, the readings of
// each subscription's limits, and the lists the page names things from (agents, accounts, models, projects).
import { Agent, ModelInfo, Project, ProviderAccount, UsageRow, UsageSample } from "@zorel/contracts"
import { Id } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client"

// The contract's `TopTurn` is not exported: the same shape here (GET /api/usage/top).
export const TopTurn = Schema.Struct({
  turnId: Id,
  chatId: Id,
  chatTitle: Schema.String,
  agentId: Schema.NullOr(Id),
  model: Schema.String,
  accountId: Schema.NullOr(Id),
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cost: Schema.Number,
  billing: Schema.Literals(["api", "subscription", "local"]),
  at: Schema.Number
})
export type TopTurn = typeof TopTurn.Type

export const usageApi = (client: Client) => ({
  /** Finished turns summed per day of this computer's time zone, project, agent, model and account (the last 62 days). */
  days: () => client.get(`/api/usage?offset=${-new Date().getTimezoneOffset()}`, Schema.Array(UsageRow)),
  /** The most expensive replies since `since` (epoch ms). */
  top: (since: number) => client.get(`/api/usage/top?since=${Math.trunc(since)}`, Schema.Array(TopTurn)),
  /** The engine's readings of every account's limits, every 5 minutes for the last day. */
  history: () => client.get("/api/processes/history", Schema.Array(UsageSample)),
  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  /** Reads one account's limit windows now; `fresh` skips the engine's four-minute cache. */
  readLimits: (accountId: string, fresh = false) => client.post(`/api/accounts/${encodeURIComponent(accountId)}/limits${fresh ? "?fresh=1" : ""}`, {}, ProviderAccount),
  agents: () => client.get("/api/agents", Schema.Array(Agent)),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  projects: () => client.get("/api/projects", Schema.Array(Project))
})
